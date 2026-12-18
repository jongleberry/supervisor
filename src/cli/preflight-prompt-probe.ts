import { globToRegExp } from '../diffcheck/exclusions.js'
import { isObject } from '../state/json.js'

const WILDCARD = /[*?[\]{}]/

/**
 * How preflight learns, inside its label query, whether a repository holds scheduled prompts: the
 * literal directory in front of `scheduledPrompts.glob` (`expression`, read on the default branch)
 * and how to test that directory's listing.
 */
export interface PromptProbe {
  expression: string
  /** Whether a listed entry matches; `undefined` means the directory existing is enough. */
  matches: ((name: string, type: string) => boolean) | undefined
}

/**
 * The probe for a glob. A glob whose wildcard part is one plain `*`/`?` segment
 * (`docs/prompts/*.md`) is tested against the directory's files. Any other shape (`**`, a wildcard
 * directory, brackets or braces) counts a repository as holding prompts whenever the literal prefix
 * exists, so a repository Phase G3 could list is never left out.
 */
export function promptProbe(glob: string): PromptProbe {
  const segments = glob.split('/').filter((segment) => segment !== '' && segment !== '.')
  const first = segments.findIndex((segment) => WILDCARD.test(segment))
  if (first === -1) {
    const name = segments.pop()!
    return {
      expression: `HEAD:${segments.join('/')}`,
      matches: (entry, type) => type === 'blob' && entry === name,
    }
  }
  const expression = `HEAD:${segments.slice(0, first).join('/')}`
  const rest = segments.slice(first)
  if (rest.length > 1 || rest[0]!.includes('**') || /[[\]{}]/.test(rest[0]!)) {
    return { expression, matches: undefined }
  }
  const pattern = globToRegExp(rest[0]!)
  return { expression, matches: (entry, type) => type === 'blob' && pattern.test(entry) }
}

/** Whether a probe result (the GraphQL `object` at the probe's expression) holds a prompt. */
export function holdsPrompts(probe: PromptProbe, result: unknown): boolean {
  if (!isObject(result)) {
    return false
  }
  if (probe.matches === undefined) {
    return true
  }
  if (!Array.isArray(result.entries)) {
    return false
  }
  return result.entries.some(
    (entry) =>
      isObject(entry) &&
      typeof entry.name === 'string' &&
      typeof entry.type === 'string' &&
      probe.matches!(entry.name, entry.type),
  )
}
