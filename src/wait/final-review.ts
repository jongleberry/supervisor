import { isObject, type JsonObject } from '../state/json.js'
import { fullRepo } from './events.js'

export const MARKER = 'final-review:'

/** GitHub sends App logins with a [bot] suffix. Keep a bare human login distinct. */
function reviewerLogin(reviewer: string): string {
  return reviewer.toLowerCase().replace(/^bot:(.+)$/, '$1[bot]')
}

export function requestedApproval(
  event: JsonObject,
  line: JsonObject,
  state: JsonObject,
  reviewer?: string,
): boolean {
  if (
    event.action !== 'submitted' ||
    !reviewer ||
    typeof line.sender !== 'string' ||
    line.sender.toLowerCase() !== reviewerLogin(reviewer)
  ) {
    return false
  }
  const review = isObject(event.payload) && event.payload.review
  if (
    !isObject(review) ||
    review.state !== 'approved' ||
    typeof review.commit_id !== 'string' ||
    review.commit_id !== event.headSha ||
    !Array.isArray(event.prs) ||
    !isObject(state.escalations)
  ) {
    return false
  }
  const key = `${MARKER}${fullRepo(event)}#${event.prs[0]}@${review.commit_id}`
  return Object.keys(state.escalations).some((name) => name.toLowerCase() === key.toLowerCase())
}
