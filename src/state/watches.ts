import { isObject, type Json, type JsonObject } from '../lib/json.js'
import { isMerged, LateReviewError, PULL_REF } from './late-review.js'
import type { RunProcess } from '../lib/process.js'
import { arrayField, loadState, StateError, updateState, withStateLock } from './store.js'

/** A merge watch: `supervisor wait` reports it when every pull request has merged. */
export interface Watch {
  id: string
  /** The session to tell. */
  notify: string
  /** Each pull request, as `<owner>/<repo>#<number>`. */
  prs: string[]
  note?: string | undefined
}

function hasId(id: string) {
  return (watch: Json): watch is JsonObject => isObject(watch) && watch.id === id
}

async function mergedAmong(run: RunProcess, refs: string[]): Promise<string[]> {
  const merged: string[] = []
  try {
    for (const ref of refs) {
      if (await isMerged(run, ref)) {
        merged.push(ref.toLowerCase())
      }
    }
  } catch (error) {
    if (!(error instanceof LateReviewError)) {
      throw error
    }
    throw new StateError(`watch add: ${error.message}`)
  }
  return merged.sort()
}

/** The stored watches. */
export async function listWatches(dir: string): Promise<Json[]> {
  return await withStateLock(dir, async () => arrayField(await loadState(dir), 'watches'))
}

/** Add a merge watch, noting which pull requests have already merged; returns the watches. */
export async function addWatch(
  dir: string,
  { id, notify, prs: given, note = '' }: Watch,
  now: () => string,
  run: RunProcess,
): Promise<Json[]> {
  // The caller may change its list while the merge states are read.
  const prs = [...given]
  if (!id || prs.length === 0 || !notify) {
    throw new StateError('watch add needs --id, --notify, and at least one --pr')
  }
  return await updateState(dir, async (state) => {
    const watches = arrayField(state, 'watches')
    if (watches.some(hasId(id))) {
      throw new StateError(`watch add: '${id}' already exists`)
    }
    const malformed = prs.find((ref) => !PULL_REF.test(ref))
    if (malformed !== undefined) {
      throw new StateError(`watch add: '${malformed}' must look like owner/repo#N`)
    }
    watches.push({ id, prs, notify, note, at: now(), merged: await mergedAmong(run, prs) })
    return watches
  })
}

/** Mark a watch as handled; returns the watches. */
export async function acknowledgeWatch(
  dir: string,
  id: string,
  now: () => string,
): Promise<Json[]> {
  return await updateState(dir, (state) => {
    const watches = arrayField(state, 'watches')
    const hit = watches.find(hasId(id))
    if (hit === undefined) {
      throw new StateError(`watch ack: no watch '${id}'`)
    }
    hit.ackedAt = now()
    return watches
  })
}

/** Remove a watch, if there is one with that id; returns the watches left. */
export async function removeWatch(dir: string, id: string): Promise<Json[]> {
  return await updateState(dir, (state) => {
    const watches = arrayField(state, 'watches').filter((entry) => !hasId(id)(entry))
    state.watches = watches
    return watches
  })
}
