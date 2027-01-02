import { get, isObject, type Json, type JsonObject } from '../lib/json.js'
import { StateError } from './store.js'

/** True when both are timestamps and `next` is before `saved`. */
function earlier(next: Json | undefined, saved: Json | undefined): boolean {
  const a = typeof next === 'string' ? Date.parse(next) : NaN
  const b = typeof saved === 'string' ? Date.parse(saved) : NaN
  return a < b
}

/**
 * Refuse a write that would move a Phase G4 cursor (`promotedThrough.<owner>/<repo>`) back. It runs
 * under the state lock on the value saved when the write starts, so a sweep whose claim expired
 * cannot undo the progress its successor recorded. Covers a one-entry and a whole-map `set`; a
 * whole-map `set` must also keep every saved repository, which only an explicit `remove` drops.
 */
export function refuseCursorRegression(state: JsonObject, keys: string[], value: Json): void {
  if (keys[0] !== 'promotedThrough' || keys.length > 2) {
    return
  }
  const found = get(state, 'promotedThrough')
  const saved = isObject(found) ? found : {}
  const entries = keys.length === 2 ? { [keys[1]!]: value } : value
  if (!isObject(entries)) {
    return
  }
  // A one-entry write keeps the other entries; only a whole-map write can drop one.
  const kept = keys.length === 2 ? saved : entries
  const dropped = Object.keys(saved).find((key) => !Object.hasOwn(kept, key))
  if (dropped !== undefined) {
    throw new StateError(
      `supervisor state: this would drop the promotedThrough entry for ${dropped}, so nothing was ` +
        `written; set each repository's entry on its own, or remove one with ` +
        `"supervisor state remove promotedThrough ${dropped}"`,
    )
  }
  for (const [key, next] of Object.entries(entries)) {
    if (typeof next === 'string' && Number.isNaN(Date.parse(next))) {
      throw new StateError(`supervisor state: promotedThrough.${key}: ${next} is not a timestamp`)
    }
    const before = get(saved, key)
    if (earlier(next, before)) {
      throw new StateError(
        `supervisor state: promotedThrough.${key} is ${String(before)}, later than ${String(next)}; ` +
          'a cursor only moves forward, so nothing was written',
      )
    }
  }
}
