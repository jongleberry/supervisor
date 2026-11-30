import { checkCollaboratorAuth } from '../cli/auth-check.js'
import type { RunProcess } from '../state/process.js'
import { FactsError } from './facts-gh.js'

/**
 * The accounts among `accounts` with push access (`write`, `maintain` or `admin`) to
 * `repository`, read live. A bot, a 404 and a lower permission are "not a writer"; a failed
 * read or an invalid answer fails the collection, as an unreadable team does: an unknown
 * permission would leave a seat such as `[writers, '!<org>/<team>']` open to the wrong people.
 */
export async function collectWriters(
  run: RunProcess,
  repository: string,
  accounts: string[],
): Promise<string[]> {
  const writers: string[] = []
  for (const account of new Set(accounts)) {
    if (account.startsWith('bot:')) continue
    const result = await checkCollaboratorAuth(repository, account, run)
    if (result.allowed) writers.push(account)
    else if (result.reason === 'api-error' || result.reason === 'invalid-response') {
      throw new FactsError(
        `Could not read ${account}'s permission on ${repository}: ${result.detail}`,
      )
    }
  }
  return writers
}
