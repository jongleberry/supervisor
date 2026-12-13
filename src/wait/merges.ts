import { inReportMode } from '../config/repos.js'
import { recordEvents, seenIds } from '../state/hook-harness.js'
import { dumps, get, isObject, type Json, type JsonObject } from '../state/json.js'
import { checkLateReview } from '../state/late-review.js'
import { arrayField, loadState, saveState, timestamp, withStateLock } from '../state/store.js'
import type { WaitContext } from './context.js'
import { compact, isDependencyBot, isMerge, refOf } from './events.js'
import { MARKER, requestedApproval } from './final-review.js'
import { enrichment, markStale } from './stale.js'
import { updateWatches } from './watches.js'

/** How many clean merges state keeps until a wait reports them. */
const QUIET_KEEP = 100
const TRACKING = ['routed', 'delegations', 'escalations', 'intake']
const DEFAULT_BOT = 'dependabot'

export interface Sweep {
  /** One compact line per event that needs action. */
  lines: JsonObject[]
  /** The same events as received, plus loop routing and live state, for crash recovery. */
  raw: JsonObject[]
  triggers: JsonObject[]
}

/** The line for a merge with review findings or a failed check; undefined when it is clean. */
async function findings(
  ctx: WaitContext,
  event: JsonObject,
  ref: string,
): Promise<JsonObject | undefined> {
  let result
  try {
    result = await checkLateReview(ctx.run, ref)
  } catch (error) {
    // Any failure returns the merge to the loop rather than ending the wait.
    return { ...compact(event), lateReviewError: String((error as Error).message).slice(0, 200) }
  }
  if (!result.unresolved && !result.late && !result.truncated) {
    return undefined
  }
  const found = { unresolved: result.unresolved, late: result.late }
  return { ...compact(event), ...found, ...(result.truncated ? { truncated: true } : {}) }
}

/**
 * True when `text` names the pull request `needle` as a whole: not inside a longer owner or
 * repository name, and not as the start of a longer number. With `bare`, a match that follows a
 * slash is skipped too, because that names the repository under some owner.
 */
function mentions(text: string, needle: string, bare: boolean): boolean {
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    const before = text.charAt(at - 1)
    const inName = /[\w.-]/.test(before) || (bare && before === '/')
    if (!inName && !/\d/.test(text.charAt(at + needle.length))) {
      return true
    }
  }
  return false
}

/**
 * True when a loop record (routing, delegation, escalation, intake) names the PR as
 * `<owner>/<repo>#N`, so the same-named repository of another owner does not match. A record that
 * names it as `<repo>#N` with no owner (free text, or an entry from before records carried the
 * owner) still matches: it cannot be told apart, and a merge reported once too often costs less
 * than a tracked one that is missed.
 */
function tracked(state: JsonObject, ref: string): boolean {
  const full = ref.toLowerCase()
  const short = full.slice(full.indexOf('/') + 1)
  return TRACKING.some((key) => {
    let value = get(state, key) ?? ''
    if (key === 'escalations' && isObject(value)) {
      // A final-review marker is dedupe bookkeeping, not a record that the loop tracks the PR.
      value = Object.fromEntries(Object.entries(value).filter(([name]) => !name.startsWith(MARKER)))
    }
    if (key === 'routed' && Array.isArray(value)) {
      // A finished record (doneAt) no longer makes a merge tracked.
      value = value.filter((entry) => !(isObject(entry) && entry.doneAt !== undefined))
    }
    const text = dumps(value).toLowerCase()
    return mentions(text, full, false) || mentions(text, short, true)
  })
}

/** Delete the final-review markers (`final-review:<ref>@<head>`) of the pull requests that merged. */
function dropMarkers(state: JsonObject, merged: string[]): void {
  const escalations = get(state, 'escalations')
  if (!isObject(escalations)) {
    return
  }
  const prefixes = merged.map((ref) => `${MARKER}${ref.toLowerCase()}@`)
  for (const name of Object.keys(escalations)) {
    if (prefixes.some((prefix) => name.toLowerCase().startsWith(prefix))) {
      delete escalations[name]
    }
  }
}

/**
 * Split a wait result's events into the ones that need action and watch triggers. A clean merge is
 * recorded in `quietMerges` (and `pendingUpdateChecks` for a dependency-bot pull request), its id
 * is marked seen, and watches are updated, all in one locked write.
 */
export async function sweep(events: Json[], ctx: WaitContext): Promise<Sweep> {
  const before = await loadState(ctx.dir)
  const seen = seenIds(before)
  const author = ctx.loaded.config.dependencyBot?.author ?? DEFAULT_BOT
  const lines: JsonObject[] = []
  const raw: JsonObject[] = []
  const quiet: string[] = []
  const quietIds: Json[] = []
  const bots = new Set<string>()
  const merged: string[] = []
  for (const event of events.filter(isObject)) {
    if (event.id !== undefined && seen.includes(event.id)) {
      continue
    }
    if (!isMerge(event)) {
      const marked = await markStale(ctx, event, compact(event))
      if (event.event === 'pull_request_review') {
        if (!requestedApproval(event, marked, before, ctx.loaded.config.finalReview.reviewer)) {
          continue
        }
        marked.resume = 'pr-shepherd'
      }
      lines.push(marked)
      raw.push({ ...event, ...enrichment(marked) })
      continue
    }
    const ref = refOf(event)
    let line = await findings(ctx, event, ref)
    if (line === undefined && tracked(before, ref)) {
      line = { ...compact(event), tracked: true }
    }
    merged.push(ref)
    const repo = ref.slice(0, ref.indexOf('#'))
    if (
      isDependencyBot(event, author) &&
      ctx.loaded.config.eventWait.updateCheck !== 'off' &&
      !inReportMode(ctx.loaded, repo)
    ) {
      bots.add(repo)
    }
    if (line === undefined) {
      quiet.push(ref)
      quietIds.push(event.id ?? null)
    } else {
      lines.push(line)
      raw.push(event)
    }
  }
  const triggers = await withStateLock(ctx.dir, async () => {
    const state = await loadState(ctx.dir)
    const log = arrayField(state, 'quietMerges')
    state.quietMerges = [...log, ...quiet].slice(-QUIET_KEEP)
    const pending = arrayField(state, 'pendingUpdateChecks')
    const now = timestamp(ctx.now())
    for (const repo of bots) {
      // One entry per repository; a newer merge moves its time forward, so a check that began
      // before this merge does not clear it (see `update-check-done --through`).
      const queued = pending.find((entry) => isObject(entry) && entry.repo === repo)
      if (isObject(queued)) {
        queued.at = now
      } else {
        pending.push({ repo, at: now })
      }
    }
    dropMarkers(state, merged)
    const found = updateWatches(state, merged)
    recordEvents(
      state,
      quietIds.filter((id) => Boolean(id)),
      null,
    )
    await saveState(ctx.dir, state)
    return found
  })
  return { lines, raw, triggers }
}
