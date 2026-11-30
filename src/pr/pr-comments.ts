import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { ghJson } from './gh-client.js'
import { prMention } from './pr-mention.js'

/** True when an issue has a comment naming this PR; a failed read warns and counts as none. */
export async function commentsPr(
  run: RunProcess,
  repo: string,
  issue: number,
  pr: number,
  repository: string,
  warnings: string[],
): Promise<boolean> {
  try {
    // `gh api --paginate` prints one array per page; `--slurp` wraps the pages in one array.
    const raw = await ghJson(
      run,
      ['api', '--paginate', '--slurp', `repos/${repo}/issues/${issue}/comments?per_page=100`],
      `api repos/${repo}/issues/${issue}/comments`,
    )
    const named = prMention(repository, repo, pr)
    return (
      Array.isArray(raw) && raw.flat().some((c) => isObject(c) && named.test(String(c.body ?? '')))
    )
  } catch (error) {
    warnings.push(
      `Comments of ${repo}#${issue} could not be read, so its "Refs" was not counted: ${(error as Error).message}`,
    )
    return false
  }
}
