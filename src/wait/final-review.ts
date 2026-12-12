import { isObject, type JsonObject } from '../state/json.js'
import { fullRepo } from './events.js'
import { reviewerLogin } from './filters.js'

export const MARKER = 'final-review:'

/** Other subscriptions can also deliver review commands. Check the sender again here. */
export function requestedApproval(
  event: JsonObject,
  line: JsonObject,
  state: JsonObject,
  reviewer?: string,
): boolean {
  if (
    event.event !== 'pull_request_review' ||
    event.action !== 'submitted' ||
    !reviewer ||
    typeof line.sender !== 'string' ||
    line.sender.toLowerCase() !== reviewerLogin(reviewer).toLowerCase()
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
