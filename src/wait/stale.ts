import { get, isObject, type JsonObject } from '../state/json.js'
import { PULL_REF } from '../state/late-review.js'
import type { WaitContext } from './context.js'
import { fullRepo } from './events.js'

const LIVE_JQ = '{state: .state, merged: (.merged_at != null), headSha: .head.sha}'

/** True for a merge-queue removal, the event the loop treats as an ejection. */
function isDequeue(event: JsonObject): boolean {
  return event.event === 'pull_request' && event.action === 'dequeued'
}

async function readLive(ctx: WaitContext, ref: string): Promise<JsonObject | undefined> {
  const match = PULL_REF.exec(ref)
  if (!match) {
    return undefined
  }
  const path = `repos/${match[1]}/${match[2]}/pulls/${match[3]}`
  try {
    const result = await ctx.run('gh', ['api', path, '--jq', LIVE_JQ])
    const live: unknown = result.code === 0 ? JSON.parse(result.stdout) : undefined
    const usable =
      isObject(live) &&
      typeof live.headSha === 'string' &&
      (live.state === 'open' || live.state === 'closed')
    return usable ? live : undefined
  } catch {
    return undefined
  }
}

const ENRICHED = ['stale', 'prState', 'prHeadSha', 'liveError']

/** The fields `markStale` added to a line, so the saved event can carry them for crash recovery. */
export function enrichment(line: JsonObject): JsonObject {
  return Object.fromEntries(
    ENRICHED.filter((key) => line[key] !== undefined).map((key) => [key, line[key]!]),
  )
}

/**
 * Add the pull request's live state and head to a merge-queue dequeue line, and mark it
 * `stale: true` when the pull request is no longer open or its head is not the event's `headSha`.
 * A relay can deliver an event hours late; acting on it would diagnose or requeue a pull request
 * that has moved on. When the live read fails, the line carries `liveError` and is not marked
 * stale, because the loop cannot tell. Any other event comes back unchanged.
 */
export async function markStale(
  ctx: WaitContext,
  event: JsonObject,
  line: JsonObject,
): Promise<JsonObject> {
  const prs = get(event, 'prs')
  const number = Array.isArray(prs) ? prs[0] : undefined
  if (!isDequeue(event) || number === undefined) {
    return line
  }
  const ref = `${fullRepo(event)}#${String(number)}`
  const live = await readLive(ctx, ref)
  if (live === undefined) {
    return { ...line, liveError: `could not read ${ref}`.slice(0, 200) }
  }
  const state = live.merged === true ? 'merged' : live.state === 'open' ? 'open' : 'closed'
  const moved = typeof event.headSha === 'string' && event.headSha !== live.headSha
  return {
    ...line,
    prState: state,
    prHeadSha: live.headSha!,
    ...(state !== 'open' || moved ? { stale: true } : {}),
  }
}
