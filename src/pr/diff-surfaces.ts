import { markerPath, parseDiffHeader, unquotePath } from './diff-paths.js'
import { exportNames, NO_SIDE } from './export-names.js'
import { appRouterRoute, sameRoute, type RouteParser } from './routes.js'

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

function removedExports(lines: string[], path: string, warnings: string[]): string[] {
  const removed = new Set<string>()
  const added = new Set<string>()
  // Each side of the diff has its own view of whether it is inside a multi-line `export {` block
  // or `const` declarator list.
  let oldSide = NO_SIDE
  let newSide = NO_SIDE
  let warned = false
  for (const line of lines) {
    if (line.startsWith('@@')) {
      // Git names the last unindented line above a hunk in its header, so an `export {` or
      // `export const a = 1,` opener further up than the context lines is still visible there.
      oldSide = newSide = exportNames(line.replace(/^@@[^@]*@@ ?/, ''), NO_SIDE).side
      continue
    }
    const kind = line[0]
    if (kind !== '-' && kind !== '+' && kind !== ' ') continue
    const content = line.slice(1)
    if (kind !== '+') {
      const read = exportNames(content, oldSide)
      oldSide = read.side
      if (kind === '-') for (const name of read.names) removed.add(name)
      if (kind === '-' && read.unread && !warned) {
        warned = true
        warnings.push(
          `A destructured export in ${path} could not be read, so its removal was not checked.`,
        )
      }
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
          sameRoute(route(newPath, true), route(oldPath, true))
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
      surfaces.exports.push(...removedExports(lines.slice(hunk), oldPath!, surfaces.warnings))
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
