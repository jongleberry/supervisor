/** Surfaces a diff removes: they become issue search terms. */
export interface Surfaces {
  files: string[]
  exports: string[]
  routes: string[]
  scripts: string[]
  /** Changed or deleted `package.json` paths, to read removed scripts from. */
  packageJsons: string[]
}

/** Maps a deleted or renamed-from path to a route path, or undefined when it is no route. */
export type RouteParser = (path: string) => string | undefined

/** App Router layout: `app/<segments>/page.tsx` or `route.ts`, minus groups and dynamic parts. */
export const appRouterRoute: RouteParser = (path) => {
  const m = /(?:^|\/)app\/(?:(.*)\/)?(?:page|route)\.(?:tsx?|jsx?|mdx)$/.exec(path)
  if (!m) return undefined
  const segments = (m[1] ?? '')
    .split('/')
    .filter((s) => s !== '' && !/^\(.*\)$/.test(s) && !/^\[.*\]$/.test(s))
  return segments.length === 0 ? undefined : `/${segments.join('/')}`
}

const DECL_RE =
  /^export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|type|interface|enum)\s+([\w$]+)/
const BRACE_RE = /^export\s*(?:type\s*)?\{([^}]*)(\})?/
const STAR_RE = /^export\s*\*\s*(?:as\s+[\w$]+\s+)?from\s*['"]([^'"]+)['"]/

function braceNames(text: string): string[] {
  return text
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter((part) => part !== '')
    .map((part) => part.split(/\s+as\s+/).pop()!)
}

function exportNames(content: string, inBlock: boolean): { names: string[]; inBlock: boolean } {
  if (inBlock) {
    return { names: braceNames(content.replace(/\}.*$/, '')), inBlock: !content.includes('}') }
  }
  const brace = BRACE_RE.exec(content)
  if (brace) return { names: braceNames(brace[1]!), inBlock: brace[2] === undefined }
  const decl = DECL_RE.exec(content)
  if (decl) return { names: [decl[1]!], inBlock: false }
  const star = STAR_RE.exec(content)
  const base = star?.[1]!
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
  const surfaces: Surfaces = { files: [], exports: [], routes: [], scripts: [], packageJsons: [] }
  for (const block of diff
    .replace(/\r\n/g, '\n')
    .split(/^diff --git /m)
    .slice(1)) {
    const lines = block.split('\n')
    const head = /^a\/(.+?) b\/(.+)$/.exec(lines[0]!)
    const hunk = lines.findIndex((line) => line.startsWith('@@'))
    const meta = hunk === -1 ? lines : lines.slice(0, hunk)
    const deleted = meta.some((line) => line.startsWith('deleted file mode'))
    const renamedFrom = meta.find((line) => line.startsWith('rename from '))?.slice(12)
    const oldPath = renamedFrom ?? head?.[1]
    const newPath = head?.[2]
    if (deleted && oldPath) surfaces.files.push(/[/:]/.test(oldPath) ? `"${oldPath}"` : oldPath)
    if ((deleted || renamedFrom !== undefined) && oldPath) {
      const found = route(oldPath)
      if (found) surfaces.routes.push(found)
    }
    const manifest = deleted ? oldPath : newPath
    if (manifest && /(?:^|\/)package\.json$/.test(manifest)) surfaces.packageJsons.push(manifest)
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
