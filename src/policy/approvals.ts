import type { RunProcess } from '../lib/process.js'
import { reviewedHead } from './code-review.js'
import { accountName, FactsError, ghObjects, text } from '../lib/gh-api.js'

type Review = Record<string, unknown>

/** A `COMMENTED` or `PENDING` review leaves a reviewer's earlier decision standing. */
const DECIDING_STATES = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'])
const FORCE_PUSHES_JQ = '.[] | select(.event == "head_ref_force_pushed") | {at: .created_at}'

/** When the pull request's head was last force-pushed, in milliseconds; undefined when never. */
async function lastForcePush(
  run: RunProcess,
  repository: string,
  number: number,
): Promise<number | undefined> {
  const endpoint = `repos/${repository}/issues/${number}/timeline?per_page=100`
  const pushes = await ghObjects(run, endpoint, FORCE_PUSHES_JQ, true)
  if (pushes.length === 0) return undefined
  const last = Math.max(...pushes.map((push) => Date.parse(text(push.at, 'force-push time'))))
  if (Number.isNaN(last))
    throw new FactsError('GitHub returned a force-push time that is not a date')
  return last
}

/**
 * Each reviewer whose latest decision is an approval of this head.
 *
 * GitHub can move a review's commit onto a head force-pushed after the review, so the commit alone
 * does not show what the reviewer saw. A review with a final-review marker counts only for the head
 * the marker names. Any other approval counts only when it was submitted after the last force-push;
 * the timeline is read only when there is such an approval.
 */
export async function approvers(
  run: RunProcess,
  repository: string,
  number: number,
  reviews: Review[],
  head: string,
): Promise<string[]> {
  const latest = new Map<string, Review>()
  for (const review of reviews) {
    const reviewer = accountName(review.user)
    if (reviewer === undefined || !DECIDING_STATES.has(review.state as string)) continue
    latest.set(reviewer, review)
  }
  const approved: string[] = []
  const unmarked: Array<[string, Review]> = []
  for (const [reviewer, review] of latest) {
    if (review.state !== 'APPROVED' || review.commit !== head) continue
    const reviewed = reviewedHead(review.marker)
    if (reviewed === undefined) unmarked.push([reviewer, review])
    else if (reviewed === head) approved.push(reviewer)
  }
  if (unmarked.length === 0) return approved
  const pushed = await lastForcePush(run, repository, number)
  for (const [reviewer, review] of unmarked) {
    // After a force-push, a missing or unreadable time is NaN: the approval does not count.
    if (pushed === undefined || Date.parse(String(review.submitted)) > pushed) {
      approved.push(reviewer)
    }
  }
  return approved
}
