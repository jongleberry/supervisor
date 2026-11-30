import type { RunProcess } from '../state/process.js'
import { PrToolError } from './gh-client.js'
import type { Dispositions } from './issue-audit.js'
import { readIssueContext, type IssueContext } from './taxonomy.js'

export interface ClosingIssue {
  repo: string
  number: number
  context: IssueContext
}

export function isScopeError(error: unknown): boolean {
  return error instanceof PrToolError && error.code === 'insufficient-scope'
}

function parseKey(key: string): [string, number] {
  const [repo, number] = key.split('#') as [string, string]
  return [repo, Number(number)]
}

/**
 * Resolves the issues the description closes. One that cannot be read is skipped with a
 * warning; a project read the token lacks the scope for only skips the project audit.
 */
export async function readClosingIssues(
  run: RunProcess,
  dispositions: Dispositions,
  warnings: string[],
): Promise<{ issues: ClosingIssue[]; scopeError?: string }> {
  const issues: ClosingIssue[] = []
  let scopeError: string | undefined
  const reads = await Promise.all(
    [...dispositions.closes].map(async (key) => {
      const [repo, number] = parseKey(key)
      try {
        return { key, repo, number, context: await readIssueContext(run, repo, number) }
      } catch (error) {
        return { key, error }
      }
    }),
  )
  // Results apply in the order of `closes`, so warnings stay deterministic.
  for (const read of reads) {
    if ('error' in read) {
      warnings.push(`Closing issue ${read.key} could not be read: ${(read.error as Error).message}`)
      if (isScopeError(read.error)) scopeError = (read.error as Error).message
      continue
    }
    const { key, repo, number, context } = read
    if (context.state === 'OPEN') issues.push({ repo, number, context })
    const projectsError = context.projectsError
    if (projectsError && isScopeError(projectsError)) scopeError = projectsError.message
    else if (projectsError) {
      warnings.push(`Project completion check failed for ${key}: ${projectsError.message}`)
    }
  }
  return { issues, ...(scopeError !== undefined ? { scopeError } : {}) }
}
