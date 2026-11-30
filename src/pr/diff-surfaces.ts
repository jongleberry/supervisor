import { markerPath, parseDiffHeader, unquotePath } from './diff-paths.js'
import { freshScan, readDeclarators, type DeclScan } from './declarators.js'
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

/** Where one side of the diff stands: inside an `export {` block, or a `const` declarator list. */
interface Side {
  block: boolean
  decl: DeclScan | null
}

function exportNames(content: string, side: Side): { names: string[]; side: Side } {
  // A new `export` ends a list that stopped on a stray trailing comma.
  if (side.decl && !/^export\b/.test(content)) {
    const read = readDeclarators(content, side.decl)
    return { names: read.names, side: { block: false, decl: read.scan } }
  }
  if (side.block) {
    return {
      names: braceNames(content.replace(/\}.*$/, '')),
      side: { block: !content.includes('}'), decl: null },
    }
  }
  const brace = BRACE_RE.exec(content)
  if (brace) {
    return { names: braceNames(brace[1]!), side: { block: brace[2] === undefined, decl: null } }
  }
  const decl = DECL_RE.exec(content)
  if (decl) {
    const isList = /^export\s+(?:declare\s+)?(?:const|let|var)\s/.test(content)
    const read = isList
      ? readDeclarators(content.slice(decl[0].length), freshScan())
      : { names: [], scan: null }
    return { names: [decl[1]!, ...read.names], side: { block: false, decl: read.scan } }
  }
  const none = { block: false, decl: null }
  const star = STAR_RE.exec(content)
  if (star?.[1] !== undefined) return { names: [star[1]], side: none }
  const base = star?.[2]!
    .split('/')
    .pop()!
    .replace(/\.[jt]sx?$/, '')
  return { names: base ? [base] : [], side: none }
}

function removedExports(lines: string[]): string[] {
  const removed = new Set<string>()
  const added = new Set<string>()
  // Each side of the diff has its own view of whether it is inside a multi-line `export {` block
  // or `const` declarator list.
  let oldSide: Side = { block: false, decl: null }
  let newSide: Side = oldSide
  for (const line of lines) {
    if (line.startsWith('@@')) {
      // Git names the last unindented line above a hunk in its header, so an `export {` opener
      // further up than the context lines is still visible there.
      const opener = BRACE_RE.exec(line.replace(/^@@[^@]*@@ ?/, ''))
      oldSide = newSide = { block: opener !== null && opener[2] === undefined, decl: null }
      continue
    }
    const kind = line[0]
    if (kind !== '-' && kind !== '+' && kind !== ' ') continue
    const content = line.slice(1)
    if (kind !== '+') {
      const read = exportNames(content, oldSide)
      oldSide = read.side
      if (kind === '-') for (const name of read.names) removed.add(name)
    }
    if (kind !== '-') {
      const read = exportNames(content, newSide)
      newSide = read.side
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
      // The comparison keeps dynamic segments: `[id]/page.tsx` and `page.tsx` are different routes.
      if (
        found &&
        !(
          renamedFrom !== undefined &&
          newPath !== undefined &&
          route(newPath, true) === route(oldPath, true)
        )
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
