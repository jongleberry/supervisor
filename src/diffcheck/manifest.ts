import type { DiffFile, DiffLine } from './types.js'

const LOCKFILE =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|go\.sum|composer\.lock)$/
const MANIFEST = /(^|\/)package\.json$/
const ENTRY = /^\s*"([^"]+)"\s*:\s*"([^"]*)"\s*,?\s*$/
/** A version range: digits with range operators, or `*`; not a script, a name, or a URL. */
const VERSION = /^(?:\*|[~^<>=v\s]*\d[\w.*+\-<>=~^|\s]*)$/

/** A lockfile records resolved versions only, so it is never a path hit. */
export const isLockfile = (path: string): boolean => LOCKFILE.test(path)

const SECTIONS = new Set([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
  'overrides',
  'resolutions',
])
/** Runtime requirements, which `engines` holds: a new Node version is no dependency bump. */
const RUNTIMES = new Set(['node', 'npm', 'pnpm', 'yarn', 'bun', 'deno'])

/** The object a changed line sits in, when its opening line is among the hunk's lines. */
function sectionOf(line: DiffLine): string | undefined {
  for (let i = line.at - 1; i >= 0; i -= 1) {
    const header = /^\s*"([^"]+)"\s*:\s*\{\s*$/.exec(line.side[i]!)
    if (header) return header[1]
  }
  return undefined
}

function entryOf(text: string): { key: string; value: string } | undefined {
  const match = ENTRY.exec(text)
  return match ? { key: match[1]!, value: match[2]! } : undefined
}

/**
 * A `package.json` edit whose only changes are version strings: each run of changes pairs removed
 * and added lines in order, with the same key and a different version value on both sides. The
 * package's own `version` is a release, not a dependency, and does not count.
 */
export function isDependencyVersionBump(file: DiffFile): boolean {
  if (!MANIFEST.test(file.path) || file.status !== 'modified' || file.lines.length === 0) {
    return false
  }
  return [...Map.groupBy(file.lines, (line) => line.block).values()].every((lines) => {
    const inDependencies = lines.every((line) => {
      const section = sectionOf(line)
      return section === undefined || SECTIONS.has(section)
    })
    if (!inDependencies) return false
    const removed = lines.filter((line) => line.kind === 'remove').map((l) => entryOf(l.text))
    const added = lines.filter((line) => line.kind === 'add').map((l) => entryOf(l.text))
    return (
      removed.length === added.length &&
      removed.every((was, i) => {
        const now = added[i]
        return (
          was !== undefined &&
          now !== undefined &&
          was.key === now.key &&
          was.key !== 'version' &&
          !RUNTIMES.has(was.key) &&
          was.value !== now.value &&
          VERSION.test(was.value) &&
          VERSION.test(now.value)
        )
      })
    )
  })
}
