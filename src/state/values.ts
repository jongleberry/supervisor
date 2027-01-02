import { get, put, type Json, type JsonObject } from '../lib/json.js'
import { UsageError } from './context.js'
import { refuseCursorRegression } from './cursor-guard.js'
import { refuseReportRegression } from './miss-rate-guard.js'
import { FIELDS } from './schema.js'
import { arrayField, expectKind, expectObject, StateError, updateState } from './store.js'

/** Refuse keys that do not start with a field of the state; returns the last one. */
function lastKey(keys: readonly string[]): string {
  if (!Object.hasOwn(FIELDS, keys[0]!) || !keys.every(Boolean)) {
    const known = Object.keys(FIELDS).sort().join(', ')
    throw new StateError(`supervisor state: '${keys.join(' ')}' must start with one of ${known}`)
  }
  return keys.at(-1)!
}

/** The object that holds the last key of a path; `create` makes the missing ones. */
function parentOf(state: JsonObject, keys: string[], create: boolean): JsonObject {
  let node = state
  keys.slice(0, -1).forEach((key, depth) => {
    const kind = depth === 0 ? FIELDS[key]! : 'object'
    if (create && !Object.hasOwn(node, key)) {
      put(node, key, kind === 'array' ? [] : {})
    }
    const name = keys.slice(0, depth + 1).join('.')
    expectKind(get(node, key), kind, name)
    node = expectObject(get(node, key), name)
  })
  return node
}

/** Only `supervisor merge record` and `merge stack` write `mergeRecords`; they check what they store. */
function checked(keys: string[]): string[] {
  if (keys[0] === 'mergeRecords') {
    throw new StateError(
      'supervisor state: mergeRecords is written only by "supervisor merge record"',
    )
  }
  return keys
}

/** A key under an array field cannot be set or removed; the error names the command that writes it. */
function notUnderArray(keys: string[], verb: string): void {
  const field = keys[0]!
  if (keys.length > 1 && FIELDS[field] === 'array') {
    // mergeRecords has no command that edits a record by key, so it gets no hint.
    const use =
      field === 'mergeRecords'
        ? ''
        : field === 'routed'
          ? '; use "supervisor state route" or "supervisor state annotate-route"'
          : '; use "supervisor state append"'
    throw new StateError(
      `supervisor state: ${field} is an array, so "${verb}" cannot address a key in it${use}`,
    )
  }
}

/**
 * Set the value at a path, given as its keys: `['lateReview', 'example-org/example-repo']`. Refuses
 * to move a promotion cursor back, to rewrite a reported miss rate, and to write `mergeRecords`.
 */
export async function setValue(dir: string, keys: string[], value: Json): Promise<void> {
  const last = lastKey(keys)
  if (keys.length === 1) {
    expectKind(value, FIELDS[last]!, last)
  }
  notUnderArray(checked(keys), 'set')
  await updateState(dir, (state) => {
    refuseReportRegression(state, keys, value)
    refuseCursorRegression(state, keys, value)
    put(parentOf(state, keys, true), last, value)
  })
}

/**
 * Add a value to the end of the list at a path, and return how many the list then holds. A positive
 * `keep` keeps only that many of the newest ones, 0 keeps all, and a negative one drops that many of
 * the oldest.
 */
export async function appendValue(
  dir: string,
  keys: string[],
  value: Json,
  keep = 0,
): Promise<number> {
  const last = lastKey(keys)
  checked(keys)
  if (!Number.isInteger(keep)) {
    throw new UsageError(`--keep must be an integer, got '${keep}'`)
  }
  return await updateState(dir, (state) => {
    const parent = parentOf(state, keys, true)
    const items = arrayField(parent, last, keys.join('.'))
    items.push(value)
    const kept = keep === 0 ? items : items.slice(-keep)
    put(parent, last, kept)
    return kept.length
  })
}

/** Remove the key at a path; false when there was nothing there. */
export async function removeValue(dir: string, keys: string[]): Promise<boolean> {
  const last = lastKey(keys)
  notUnderArray(keys, 'remove')
  return await updateState(dir, (state) => {
    refuseReportRegression(state, keys, undefined)
    if (!Object.hasOwn(state, keys[0]!)) {
      return false
    }
    const parent = parentOf(state, keys, false)
    // A key that holds null is deleted but reported as absent, as it always has been.
    const removed = (get(parent, last) ?? null) !== null
    delete parent[last]
    return removed
  })
}
