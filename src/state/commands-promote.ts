import { parseArgs } from 'node:util'
import { FLAG, TEXT, UsageError, type StateContext } from './context.js'
import { get, put, type JsonObject } from '../lib/json.js'
import { loadState, objectField, saveState } from './store.js'

/** The overlap a Phase G4 cursor keeps behind what it covered, for PRs GitHub indexes late. */
const OVERLAP_MS = 60 * 60 * 1000
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

function time(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) {
    return undefined
  }
  const ms = Date.parse(value)
  if (!UTC.test(value) || Number.isNaN(ms)) {
    throw new UsageError(`--${flag} must be a UTC timestamp (YYYY-MM-DDTHH:MM:SSZ), not "${value}"`)
  }
  return ms
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z')
}

function parse(args: string[]) {
  const options = {
    pr: TEXT,
    'closed-at': TEXT,
    'window-end': TEXT,
    forget: TEXT,
    'keep-cursor': FLAG,
  }
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true })
  const repo = positionals[0]
  if (positionals.length !== 1 || !/^[^/\s]+\/[^/\s]+$/.test(repo!)) {
    throw new UsageError('one <owner>/<repo> is required')
  }
  const forget = values.forget
  const closedAt = time(values['closed-at'], 'closed-at')
  const windowEnd = time(values['window-end'], 'window-end')
  const pr = values.pr
  const byPr = pr !== undefined && closedAt !== undefined
  if (byPr === (windowEnd !== undefined) || (pr === undefined) !== (closedAt === undefined)) {
    throw new UsageError('pass either --pr with --closed-at, or --window-end')
  }
  if (pr !== undefined && !/^[1-9]\d*$/.test(pr)) {
    throw new UsageError(`--pr must be a pull request number, not "${pr}"`)
  }
  if (forget !== undefined && (!byPr || !/^[1-9]\d*$/.test(forget))) {
    throw new UsageError('--forget takes a pull request number, with --pr and --closed-at')
  }
  if (values['keep-cursor'] && !byPr) {
    throw new UsageError('--keep-cursor takes --pr and --closed-at')
  }
  const covered = (closedAt ?? windowEnd)!
  return {
    repo: repo!,
    pr,
    closedAt: values['closed-at'],
    covered,
    forget,
    keep: values['keep-cursor'] === true,
  }
}

/**
 * Record Phase G4's progress for one repository in one update: `--pr` with `--closed-at` after a
 * promotion, `--window-end` after a pass that completed its whole window. The cursor
 * (`promotedThrough.<repo>`) moves to the covered time minus the one-hour overlap, and never back,
 * so a sweep whose claim expired cannot undo its successor's progress. The promoted PR joins
 * `promotedRecent.<repo>`, which lets the next pass skip the PRs it re-lists in the overlap without
 * spending its cap; entries that closed more than an hour before the cursor are pruned, since no
 * listing reaches them again. `--forget <N>` with `--pr` also drops PR N in the same update, for a
 * stack parent whose branch just took the promoted child's learnings after it was promoted: the
 * cursor drops to an hour before the parent's recorded `closedAt` when it sits later, so the
 * parent is reached and promoted again, and nothing is pruned before it is. A PR that is not
 * recorded changes nothing. `--keep-cursor` with `--pr` records the PR without moving the cursor,
 * for a stack ancestor promoted again mid-pass: its `closedAt` would carry the cursor past older
 * PRs the pass has not reached. A cursor that is not yet set still moves.
 */
export async function promoteRecord(args: string[], ctx: StateContext): Promise<void> {
  const { repo, pr, closedAt, covered, forget, keep } = parse(args)
  const state = await loadState(ctx.dir)
  const cursors = objectField(state, 'promotedThrough')
  const saved = get(cursors, repo)
  const savedMs = typeof saved === 'string' ? Date.parse(saved) : NaN
  const next = covered - OVERLAP_MS
  let cursor = savedMs >= next || (keep && !Number.isNaN(savedMs)) ? (saved as string) : iso(next)
  const recent = objectField(objectField(state, 'promotedRecent'), repo, `promotedRecent.${repo}`)
  // A stale pass can record a PR after its successor recorded the PR's later close: keep the later.
  const before = get(recent, pr ?? '')
  if (pr !== undefined && !(Date.parse(String(before)) > Date.parse(closedAt!))) {
    put(recent, pr, closedAt!)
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
  await saveState(ctx.dir, state)
  ctx.print({ repo, promotedThrough: cursor, promotedRecent: kept })
}
