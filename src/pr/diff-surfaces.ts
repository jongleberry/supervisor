import { markerPath, parseDiffHeader, unquotePath } from './diff-paths.js'
import { appRouterRoute, type RouteParser } from './routes.js'

/** Surfaces a diff removes: they become issue search terms. */
export interface Surfaces {
  files: string[]
  exports: string[]
  routes: string[]
  scripts: string[]
  /** Changed, renamed or deleted `package.json` files: the path before and after the change. */
  packageJsons: Array<{ before: string; after: string }>
  /** Diff blocks whose paths could not be read, so their removals were not checked. */
  warnings: string[]
}

const DECL_RE =
  /^export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|type|interface|enum)\s+([\w$]+)/
const BRACE_RE = /^export\s*(?:type\s*)?\{([^}]*)(\})?/
const STAR_RE = /^export\s*\*\s*(?:as\s+([\w$]+)\s+)?from\s*['"]([^'"]+)['"]/

function braceNames(text: string): string[] {
  return text
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter((part) => part !== '')
    .map((part) => part.split(/\s+as\s+/).pop()!)
}

const STRING_OR_COMMENT_RE =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\/.*|\/\*[\s\S]*?\*\//g

/** The text without `//` and `/* *\/` comments; comment markers inside strings stay. */
function stripComments(text: string): string {
  return text.replace(STRING_OR_COMMENT_RE, (_all, quoted: string | undefined) => quoted ?? ' ')
}

/** The names after the first in `export const a = 1, b = 2`: those after a top-level comma. */
function otherDeclarators(content: string, decl: RegExpExecArray): string[] {
  if (!/^export\s+(?:declare\s+)?(?:const|let|var)\s/.test(content)) return []
  const names: string[] = []
  let depth = 0
  let quote = ''
  const rest = stripComments(content.slice(decl[0].length))
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i]!
    if (quote !== '') {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) {
      // A declarator may carry a type or initializer, or stand bare before the next `,` or `;`.
      const next = /^\s*([\w$]+)\s*(?:[=:,;]|$)/.exec(rest.slice(i + 1))
      if (next) names.push(next[1]!)
    }
  }
  return names
}

function exportNames(content: string, inBlock: boolean): { names: string[]; inBlock: boolean } {
  if (inBlock) {
    return { names: braceNames(content.replace(/\}.*$/, '')), inBlock: !content.includes('}') }
  }
  const brace = BRACE_RE.exec(content)
  if (brace) return { names: braceNames(brace[1]!), inBlock: brace[2] === undefined }
  const decl = DECL_RE.exec(content)
  if (decl) return { names: [decl[1]!, ...otherDeclarators(content, decl)], inBlock: false }
  const star = STAR_RE.exec(content)
  if (star?.[1] !== undefined) return { names: [star[1]], inBlock: false }
  const base = star?.[2]!
    .split('/')
    .pop()!
    .replace(/\.[jt]sx?$/, '')
  return { names: base ? [base] : [], inBlock: false }
}

function removedExports(lines: string[]): string[] {
  const removed = new Set<string>()
  const added = new Set<string>()
  // Each side of the diff has its own view of whether it is inside a multi-line `export {` block.
  let oldIn = false
  let newIn = false
  for (const line of lines) {
    if (line.startsWith('@@')) {
      // Git names the last unindented line above a hunk in its header, so an `export {` opener
      // further up than the context lines is still visible there.
      const opener = BRACE_RE.exec(line.replace(/^@@[^@]*@@ ?/, ''))
      oldIn = newIn = opener !== null && opener[2] === undefined
      continue
    }
    const kind = line[0]
    if (kind !== '-' && kind !== '+' && kind !== ' ') continue
    const content = line.slice(1)
    if (kind !== '+') {
      const read = exportNames(content, oldIn)
      oldIn = read.inBlock
      if (kind === '-') for (const name of read.names) removed.add(name)
    }
    if (kind !== '-') {
      const read = exportNames(content, newIn)
      newIn = read.inBlock
      if (kind === '+') for (const name of read.names) added.add(name)
    }
  }
  return [...removed].filter((name) => !added.has(name))
}

/** Reads removed files, exports and routes from a unified diff. */
export function parseDiffSurfaces(diff: string, route: RouteParser = appRouterRoute): Surfaces {
  const surfaces: Surfaces = {
    files: [],
    exports: [],
    routes: [],
    scripts: [],
    packageJsons: [],
    warnings: [],
  }
  for (const block of diff
    .replace(/\r\n/g, '\n')
    .split(/^diff --git /m)
    .slice(1)) {
    const lines = block.split('\n')
    const head = parseDiffHeader(lines[0]!)
    const hunk = lines.findIndex((line) => line.startsWith('@@'))
    const meta = hunk === -1 ? lines : lines.slice(0, hunk)
    const deleted = meta.some((line) => line.startsWith('deleted file mode'))
    const named = (prefix: string) =>
      meta.find((line) => line.startsWith(prefix))?.slice(prefix.length)
    const renamedFrom = named('rename from ')
    const renamedTo = named('rename to ')
    const oldPath =
      (renamedFrom === undefined ? undefined : unquotePath(renamedFrom)) ??
      head?.before ??
      markerPath(meta, '--- ')
    // A rename names its paths outright; the header is ambiguous when a path holds ` b/`.
    const newPath =
      (renamedTo === undefined ? undefined : unquotePath(renamedTo)) ??
      head?.after ??
      markerPath(meta, '+++ ')
    if (oldPath === undefined && newPath === undefined) {
      surfaces.warnings.push(
        `A diff block's paths could not be read, so its removals were not checked: ${lines[0]!.slice(0, 100)}`,
      )
      continue
    }
    if (deleted && oldPath) surfaces.files.push(/[/:]/.test(oldPath) ? `"${oldPath}"` : oldPath)
    if ((deleted || renamedFrom !== undefined) && oldPath) {
      const found = route(oldPath)
      // A rename that keeps the route (a moved group folder, say) removes nothing.
      if (
        found &&
        !(renamedFrom !== undefined && newPath !== undefined && route(newPath) === found)
      ) {
        surfaces.routes.push(found)
      }
    }
    const isManifest = (path?: string) => /(?:^|\/)package\.json$/.test(String(path))
    // A rename to a name that is not a manifest removes the manifest, as a deletion does.
    const removed = deleted || (renamedFrom !== undefined && !isManifest(newPath))
    const manifest = removed ? oldPath : newPath
    if (manifest && isManifest(manifest)) {
      surfaces.packageJsons.push({ before: oldPath ?? manifest, after: manifest })
    }
    if (hunk !== -1 && /\.[cm]?[jt]sx?$/.test(oldPath ?? '')) {
      surfaces.exports.push(...removedExports(lines.slice(hunk)))
    }
  }
  return surfaces
}

/**
 * Script names in `base` but not in `head`. Empty text counts as no scripts, so a manifest added
 * or deleted by the PR is fine; text that is not valid JSON throws, so the caller can skip it.
 */
export function removedScripts(base: string, head: string): string[] {
  const read = (text: string): string[] => {
    if (text.trim() === '') return []
    const scripts = (JSON.parse(text) as { scripts?: Record<string, unknown> } | null)?.scripts
    return scripts !== null && typeof scripts === 'object' ? Object.keys(scripts) : []
  }
  const after = new Set(read(head))
  return read(base).filter((name) => !after.has(name))
}
