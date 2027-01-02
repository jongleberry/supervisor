import { get, isObject, type JsonObject } from '../lib/json.js'
import { pruneDone } from './routed.js'
import { arrayField, expectArray, StateError, updateState } from './store.js'

/** An item handed to someone, and where it went. */
export interface Route {
  what: string
  to: string
  evidence?: string | undefined
  issue?: string | undefined
  note?: string | undefined
}

/** Which routed items to annotate, and with what. */
export interface RouteAnnotation {
  /** Text that `what` contains. */
  match: string
  /** `what` must equal the text. */
  exact?: boolean | undefined
  /** Annotate every match; otherwise exactly one item must match. */
  all?: boolean | undefined
  note?: string | undefined
  issue?: string | undefined
  /** Mark the item finished, so a merge of its pull request no longer counts as tracked. */
  done?: boolean | undefined
}

/** Record where an item was routed, and drop the items done over 7 days ago. */
export async function recordRoute(
  dir: string,
  route: Route,
  now: () => string,
): Promise<JsonObject> {
  return await updateState(dir, (state) => {
    const entry: JsonObject = { what: route.what, to: route.to, at: now() }
    for (const key of ['evidence', 'issue', 'note'] as const) {
      if (route[key]) {
        entry[key] = route[key]
      }
    }
    arrayField(state, 'routed').push(entry)
    pruneDone(state, now())
    return entry
  })
}

/** Annotate the routed items that match, and return them. Throws when none or too many do. */
export async function annotateRoute(
  dir: string,
  { match, exact, all, note, issue, done }: RouteAnnotation,
  now: () => string,
): Promise<JsonObject[]> {
  return await updateState(dir, (state) => {
    const routed = expectArray(get(state, 'routed') ?? [], 'routed')
    const hits = routed.filter(
      (entry): entry is JsonObject =>
        isObject(entry) &&
        typeof entry.what === 'string' &&
        (exact ? entry.what === match : entry.what.includes(match)) &&
        // Marking done looks only at open records, so a done route does not block a redispatch.
        !(done && entry.doneAt !== undefined),
    )
    if (hits.length === 0 || (hits.length > 1 && !all)) {
      const want = all ? 'need at least 1' : 'need exactly 1'
      throw new StateError(`annotate-route: ${hits.length} entries match '${match}'; ${want}`)
    }
    const at = now()
    for (const hit of hits) {
      if (note !== undefined) {
        hit.note = note
      }
      if (issue) {
        hit.issue = issue
      }
      if (done) {
        hit.doneAt = at
      }
    }
    pruneDone(state, at)
    return hits
  })
}
