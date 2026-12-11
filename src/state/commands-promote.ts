import { parseArgs } from 'node:util'
import { TEXT, UsageError, type StateContext } from './context.js'
import { get, put, type JsonObject } from './json.js'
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
  const options = { pr: TEXT, 'closed-at': TEXT, 'window-end': TEXT, forget: TEXT }
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true })
  const repo = positionals[0]
  if (positionals.length !== 1 || !/^[^/\s]+\/[^/\s]+$/.test(repo!)) {
    throw new UsageError('one <owner>/<repo> is required')
  }
  const forget = values.forget
  if (forget !== undefined) {
    if (!/^[1-9]\d*$/.test(forget) || Object.keys(values).length !== 1) {
      throw new UsageError('--forget takes one pull request number and no other flag')
    }
    return { repo: repo!, forget }
  }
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
  return { repo: repo!, pr, closedAt: values['closed-at'], covered: (closedAt ?? windowEnd)! }
}

/**
 * `--forget <N>`: drop a PR from `promotedRecent` so the next pass promotes it again, for a PR
 * whose branch took a stack child's learnings after it was promoted. The cursor drops to an hour
 * before the PR's recorded `closedAt` when it sits later, so the next listing reaches the PR; the
 * entries it re-lists are still skipped. A PR that is not recorded changes nothing.
 */
async function forgetPr(repo: string, pr: string, ctx: StateContext): Promise<void> {
  const state = await loadState(ctx.dir)
  const cursors = objectField(state, 'promotedThrough')
  const recent = objectField(objectField(state, 'promotedRecent'), repo, `promotedRecent.${repo}`)
  const closedAt = get(recent, pr)
  if (closedAt !== undefined) {
    const reach = Date.parse(String(closedAt)) - OVERLAP_MS
    const saved = get(cursors, repo)
    if (typeof saved === 'string' && Date.parse(saved) > reach) {
      put(cursors, repo, iso(reach))
    }
    delete recent[pr]
    put(objectField(state, 'promotedRecent'), repo, recent)
    await saveState(ctx.dir, state)
  }
  const cursor = get(cursors, repo)
  ctx.print({ repo, promotedThrough: cursor ?? null, promotedRecent: recent })
}

/**
 * Record Phase G4's progress for one repository in one update: `--pr` with `--closed-at` after a
 * promotion, `--window-end` after a pass that completed its whole window. The cursor
 * (`promotedThrough.<repo>`) moves to the covered time minus the one-hour overlap, and never back,
 * so a sweep whose claim expired cannot undo its successor's progress. The promoted PR joins
 * `promotedRecent.<repo>`, which lets the next pass skip the PRs it re-lists in the overlap without
 * spending its cap; entries that closed more than an hour before the cursor are pruned, since no
 * listing reaches them again.
 */
export async function promoteRecord(args: string[], ctx: StateContext): Promise<void> {
  const parsed = parse(args)
  if ('forget' in parsed) {
    return forgetPr(parsed.repo, parsed.forget, ctx)
  }
  const { repo, pr, closedAt, covered } = parsed
  const state = await loadState(ctx.dir)
  const cursors = objectField(state, 'promotedThrough')
  const saved = get(cursors, repo)
  const savedMs = typeof saved === 'string' ? Date.parse(saved) : NaN
  const next = covered - OVERLAP_MS
  const cursor = savedMs >= next ? (saved as string) : iso(next)
  put(cursors, repo, cursor)
  const recent = objectField(objectField(state, 'promotedRecent'), repo, `promotedRecent.${repo}`)
  // A stale pass can record a PR after its successor recorded the PR's later close: keep the later.
  const before = get(recent, pr ?? '')
  if (pr !== undefined && !(Date.parse(String(before)) > Date.parse(closedAt!))) {
    put(recent, pr, closedAt!)
  }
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
