import { isObject, type JsonObject } from '../lib/json.js'
import { arrayField } from './store.js'

/** How long a finished routed record stays in state before a write drops it. */
const DONE_KEEP_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Drop `routed` records marked done (`doneAt`) more than seven days before `now`. An open record,
 * or one whose `doneAt` is unreadable, is kept. Dispatch dedupe only looks back 24 hours and the
 * ejection follow-up ends when the work is done, so nothing the loop relies on is dropped.
 */
export function pruneDone(state: JsonObject, now: string): void {
  const cutoff = Date.parse(now) - DONE_KEEP_MS
  state.routed = arrayField(state, 'routed').filter(
    (entry) =>
      !isObject(entry) || typeof entry.doneAt !== 'string' || !(Date.parse(entry.doneAt) < cutoff),
  )
}
