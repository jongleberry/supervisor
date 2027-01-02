import { UsageError } from './context.js'
import { get, put, type JsonObject } from '../lib/json.js'
import { objectField, updateState } from './store.js'

/** The overlap a Phase G4 cursor keeps behind what it covered, for PRs GitHub indexes late. */
const OVERLAP_MS = 60 * 60 * 1000
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

/** One promoted pull request. */
export interface PromotedPull {
  /** `<owner>/<repo>` */
  repository: string
  pr: number
  /** When it closed, as a UTC timestamp. */
  closedAt: string
  /** Another pull request to promote again. */
  forget?: number | undefined
  /** Leave a cursor that is already set where it is. */
  keepCursor?: boolean | undefined
}

/** A pass that completed its whole window. */
export interface PromotedWindow {
  repository: string
  /** When the window ended, as a UTC timestamp. */
  windowEnd: string
}

/** What is stored for the repository after the update. */
export type PromotionState = {
  repo: string
  promotedThrough: string
  promotedRecent: JsonObject
}

function time(value: string, flag: string): number {
  const ms = Date.parse(value)
  if (!UTC.test(value) || Number.isNaN(ms)) {
    throw new UsageError(`--${flag} must be a UTC timestamp (YYYY-MM-DDTHH:MM:SSZ), not "${value}"`)
  }
  return ms
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z')
}

function checkNumber(value: number, flag: string): string {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new UsageError(`--${flag} must be a pull request number`)
  }
  return String(value)
}

/**
 * Record Phase G4's progress for one repository in one update: a pull request after its
 * promotion, or the end of the window after a pass that completed its whole window. The cursor
 * (`promotedThrough.<repo>`) moves to the covered time minus the one-hour overlap, and never back,
 * so a sweep whose claim expired cannot undo its successor's progress. The promoted PR joins
 * `promotedRecent.<repo>`, which lets the next pass skip the PRs it re-lists in the overlap without
 * spending its cap; entries that closed more than an hour before the cursor are pruned, since no
 * listing reaches them again. `forget` also drops that PR in the same update, for a
 * stack parent whose branch just took the promoted child's learnings after it was promoted: the
 * cursor drops to an hour before the parent's recorded `closedAt` when it sits later, so the
 * parent is reached and promoted again, and nothing is pruned before it is. A PR that is not
 * recorded changes nothing. `keepCursor` records the PR without moving the cursor,
 * for a stack ancestor promoted again mid-pass: its `closedAt` would carry the cursor past older
 * PRs the pass has not reached. A cursor that is not yet set still moves.
 */
export async function recordPromotion(
  dir: string,
  promoted: PromotedPull | PromotedWindow,
): Promise<PromotionState> {
  const repo = promoted.repository
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    throw new UsageError('one <owner>/<repo> is required')
  }
  const pull = 'pr' in promoted ? promoted : undefined
  const covered =
    'pr' in promoted ? time(promoted.closedAt, 'closed-at') : time(promoted.windowEnd, 'window-end')
  const pr = pull && checkNumber(pull.pr, 'pr')
  const forget = pull?.forget === undefined ? undefined : checkNumber(pull.forget, 'forget')
  return await updateState(dir, (state) => {
    const cursors = objectField(state, 'promotedThrough')
    const saved = get(cursors, repo)
    const savedMs = typeof saved === 'string' ? Date.parse(saved) : NaN
    const next = covered - OVERLAP_MS
    const stays = savedMs >= next || (pull?.keepCursor === true && !Number.isNaN(savedMs))
    let cursor = stays ? (saved as string) : iso(next)
    const recent = objectField(objectField(state, 'promotedRecent'), repo, `promotedRecent.${repo}`)
    // A stale pass can record a PR after its successor recorded the PR's later close: keep the later.
    if (pull && pr && !(Date.parse(String(get(recent, pr))) > covered)) {
      put(recent, pr, pull.closedAt)
    }
    const forgotten = forget === undefined ? undefined : get(recent, forget)
    if (forgotten !== undefined) {
      const reach = iso(Date.parse(String(forgotten)) - OVERLAP_MS)
      cursor = Date.parse(cursor) > Date.parse(reach) ? reach : cursor
      delete recent[forget!]
    }
    put(cursors, repo, cursor)
    const floor = Date.parse(cursor) - OVERLAP_MS
    const kept: JsonObject = {}
    for (const [key, value] of Object.entries(recent)) {
      if (!(Date.parse(String(value)) < floor)) {
        put(kept, key, value)
      }
    }
    put(objectField(state, 'promotedRecent'), repo, kept)
    return { repo, promotedThrough: cursor, promotedRecent: kept }
  })
}
