import type { Hit } from './types.js'

/** One per-repository carve-out: hits of one content rule on files matching a glob are not blockers. */
export interface AlwaysHumanExclusion {
  /** `<owner>/<repo>`, matched case-insensitively. */
  repo: string
  /** A content rule from `EXEMPTABLE_RULES`. */
  rule: string
  /** Globs over the changed file's path. */
  paths: string[]
}

/**
 * The only content rules a repository may carve out: code-scope rules that match text that may be
 * inert in a fixture or test. Secret rules, CI-scope rules, path rules and agent or policy files
 * are never exemptable. `schemas/config.json` lists the same names, and a test keeps them equal.
 */
export const EXEMPTABLE_RULES: readonly string[] = [
  'lock or isolation level',
  'irreversible delete',
]

const REGEXP_SPECIAL = /[.+^${}()|[\]\\]/g

/**
 * A glob as a regular expression over a whole `/`-separated path: `**` crosses directories, `*` and
 * `?` stay inside one path segment, and `**` followed by `/` also matches no directory at all.
 */
export function globToRegExp(glob: string): RegExp {
  let source = ''
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i]!
    if (char === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/'
      source += slash ? '(?:.*/)?' : '.*'
      i += slash ? 2 : 1
    } else if (char === '*') source += '[^/]*'
    else if (char === '?') source += '[^/]'
    else source += char.replace(REGEXP_SPECIAL, '\\$&')
  }
  return new RegExp(`^${source}$`)
}

/**
 * Whether `path` matches the glob. A glob with no `/` matches a file name in any directory
 * (`*_tests.rs`). A glob with a `/` matches from the repository root or below any directory, so
 * `fixtures/**` covers `crates/app/fixtures/x.ts`; start it with `/` to anchor it at the root.
 */
export function pathMatches(path: string, glob: string): boolean {
  if (glob.startsWith('/')) return globToRegExp(glob.slice(1)).test(path)
  if (!glob.includes('/')) return globToRegExp(glob).test(path.slice(path.lastIndexOf('/') + 1))
  return globToRegExp(glob).test(path) || globToRegExp(`**/${glob}`).test(path)
}

/**
 * Splits always-human hits into the ones that stay and the ones a configured exclusion drops. Only
 * a hit of an exemptable content rule, in the named repository, on a file matching one of the
 * entry's globs, is dropped; a path hit has no line and is never dropped.
 */
export function splitExcluded(
  hits: readonly Hit[],
  repository: string,
  exclusions: readonly AlwaysHumanExclusion[],
): { hits: Hit[]; excluded: Hit[] } {
  const repo = repository.toLowerCase()
  const mine = exclusions.filter(
    (entry) => entry.repo.toLowerCase() === repo && EXEMPTABLE_RULES.includes(entry.rule),
  )
  const kept: Hit[] = []
  const excluded: Hit[] = []
  for (const hit of hits) {
    const dropped =
      hit.check === 'always-human' &&
      hit.line !== undefined &&
      // A moved file's line belongs to both paths: each must be covered by some entry for the rule.
      [hit.file, ...(hit.oldFile === undefined ? [] : [hit.oldFile])].every((path) =>
        mine.some(
          (entry) =>
            entry.rule === hit.rule && entry.paths.some((glob) => pathMatches(path, glob)),
        ),
      )
    ;(dropped ? excluded : kept).push(hit)
  }
  return { hits: kept, excluded }
}
