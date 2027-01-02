import { accountName, commitSha, ghObjects } from '../lib/gh-api.js'
import type { PullReview } from './code-review.js'
import type { RunProcess } from '../lib/process.js'

const REVIEWS_JQ = '.[] | {user: (.user | {login, type}), state, commit: .commit_id, body}'

/** The pull request's current head commit. */
export async function readHead(
  run: RunProcess,
  repository: string,
  number: number,
): Promise<string> {
  const [pull] = await ghObjects(run, `repos/${repository}/pulls/${number}`, '{head: .head.sha}')
  return commitSha(pull?.head, 'head SHA')
}

/** The reviews a `gh api .../reviews` read printed, as the final-review mapping reads them. */
export function pullReviews(raw: Array<Record<string, unknown>>): PullReview[] {
  const reviews: PullReview[] = []
  for (const entry of raw) {
    const author = accountName(entry.user)
    if (author === undefined || typeof entry.state !== 'string' || typeof entry.body !== 'string') {
      continue
    }
    reviews.push({
      author,
      state: entry.state,
      commit: typeof entry.commit === 'string' ? entry.commit : null,
      body: entry.body,
    })
  }
  return reviews
}

/** The pull request's reviews, including bodies so a final-review marker can be mapped. */
export async function readReviews(
  run: RunProcess,
  repository: string,
  number: number,
): Promise<PullReview[]> {
  const raw = await ghObjects(
    run,
    `repos/${repository}/pulls/${number}/reviews?per_page=100`,
    REVIEWS_JQ,
    true,
  )
  return pullReviews(raw)
}
