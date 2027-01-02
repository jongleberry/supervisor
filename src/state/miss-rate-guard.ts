import { isDeepStrictEqual } from 'node:util'
import { get, isObject, put, type Json, type JsonObject } from '../lib/json.js'
import { StateError } from './store.js'

const FIELD = 'missRateReports'

/** The map as it would be after the write: `value` set at the path, or the path removed. */
function after(saved: JsonObject, keys: string[], value: Json | undefined): JsonObject {
  if (keys.length === 1) {
    return isObject(value) ? value : {}
  }
  const map = structuredClone(saved)
  let node = map
  for (const key of keys.slice(1, -1)) {
    const next = get(node, key) ?? {}
    if (!isObject(next)) {
      return map
    }
    put(node, key, next)
    node = next
  }
  const last = keys.at(-1)!
  if (value === undefined) {
    delete node[last]
  } else {
    put(node, last, value)
  }
  return map
}

function refuse(repo: string, why: string): never {
  throw new StateError(`supervisor state: ${FIELD}.${repo} ${why}; nothing was written`)
}

const same = isDeepStrictEqual // key order never matters

/** `YYYY-MM-DD` that is a real calendar day: 2026-02-30 is not, and 2028-02-29 is. */
export function isCalendarDate(text: unknown): boolean {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return false
  }
  const [year, month, day] = text.split('-').map(Number) as [number, number, number]
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** The UTC day after a `YYYY-MM-DD` day. */
export function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** What the schema cannot say: lowercase repository keys, real dates, and an end not before its start. */
function refuseMalformed(result: JsonObject): void {
  for (const [repo, entry] of Object.entries(result)) {
    if (repo !== repo.toLowerCase()) {
      refuse(repo, 'is not lowercase; cursors are keyed by the lowercased <owner>/<repo>')
    }
    if (!isObject(entry)) {
      refuse(repo, 'is not an object')
    }
    const now = entry
    if (now.through === undefined && now.pending === undefined) {
      refuse(repo, 'has neither through nor pending; a cursor needs one of them')
    }
    const pending = isObject(now.pending) ? now.pending : {}
    for (const [name, day] of [
      ['through', now.through],
      ['pending.start', pending.start],
      ['pending.end', pending.end],
    ] as const) {
      if (day !== undefined && !isCalendarDate(day)) {
        refuse(repo, `${name} ${JSON.stringify(day)} is not a calendar date (YYYY-MM-DD)`)
      }
    }
    if (String(pending.end) < String(pending.start)) {
      refuse(repo, `pending period ${String(pending.id)} ends before it starts`)
    }
  }
}

/**
 * Refuse a write to `missRateReports` (a set, or a remove when `value` is undefined) that would
 * undo progress another sweep recorded. It compares the whole saved map with the map the write
 * would leave, under the state lock, so a sweep whose claim expired cannot erase a cursor, move
 * `through` back, restart a period that was delivered, or change or drop a saved `pending` period
 * before it is delivered (delivery moves `through` to its end).
 */
export function refuseReportRegression(
  state: JsonObject,
  keys: string[],
  value: Json | undefined,
): void {
  if (keys[0] !== FIELD) {
    return
  }
  const held = get(state, FIELD)
  const saved = isObject(held) ? held : {}
  const result = after(saved, keys, value)
  refuseMalformed(result)
  for (const [repo, entry] of Object.entries(saved)) {
    const was = entry as JsonObject // the schema keeps each saved entry an object
    const now = get(result, repo)
    if (!isObject(now)) {
      refuse(repo, 'has a saved cursor that this write would erase')
    }
    if (
      typeof was.through === 'string' &&
      (typeof now.through !== 'string' || now.through < was.through)
    ) {
      refuse(
        repo,
        `through is ${was.through}, later than ${String(now.through)}; a cursor only moves forward`,
      )
    }
    if (isObject(was.pending)) {
      const delivered = typeof now.through === 'string' && now.through === was.pending.end
      if (!delivered && !same(now.pending, was.pending)) {
        const id = String(was.pending.id)
        refuse(
          repo,
          `has pending period ${id} saved; it leaves only by delivery, with through moved to its end`,
        )
      }
    }
  }
  for (const [repo, entry] of Object.entries(result)) {
    const now = entry as JsonObject // refuseMalformed left only objects with a through or pending
    const was = get(saved, repo)
    const pending = now.pending
    if (!isObject(pending)) {
      continue
    }
    // A period starts the day after `through`; a changed one must also clear the saved `through`.
    const changed = !same(pending, isObject(was) ? was.pending : undefined)
    const days = [now.through, changed && isObject(was) ? was.through : undefined]
    if (days.some((day) => typeof day === 'string' && String(pending.start) <= day)) {
      refuse(
        repo,
        `pending period ${String(pending.id)} starts on or before through, so it was already delivered`,
      )
    }
    if (typeof now.through === 'string' && pending.start !== nextDay(now.through)) {
      refuse(
        repo,
        `pending period ${String(pending.id)} must start the day after through (${nextDay(now.through)}), or days are left unreported`,
      )
    }
  }
}
