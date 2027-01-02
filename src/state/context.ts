/** An argument that a function or a subcommand cannot accept; a command prints its help and exits 2. */
export class UsageError extends Error {}

/** True for a `UsageError` and for an argument `parseArgs` rejected. */
export function isUsageError(error: unknown): boolean {
  const code = (error as { code?: unknown }).code
  return (
    error instanceof UsageError || (typeof code === 'string' && code.startsWith('ERR_PARSE_ARGS'))
  )
}

export const TEXT = { type: 'string' } as const
export const FLAG = { type: 'boolean' } as const
export const TEXTS = { type: 'string', multiple: true } as const

export function need(value: string | undefined, flag: string): string {
  if (value === undefined) {
    throw new UsageError(`--${flag} is required`)
  }
  return value
}

/** Refuse a number that is not a count. */
export function checkCount(count: number, name: string): void {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new UsageError(`${name} must be a non-negative integer, got '${count}'`)
  }
}

/** Owner and repository names: safe in a file name, a URL path, and generated script text. */
export const NAME = /^[\w.-]+$/

/** `<owner>/<repo>`, the key of every per-repository record. */
export const REPOSITORY = /^[\w.-]+\/[\w.-]+$/
