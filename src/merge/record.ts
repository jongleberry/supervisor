import type { JsonObject } from '../lib/json.js'
import { logCheck, warnOnStderr } from '../policylog/store.js'
import { PULL_REF } from '../state/late-review.js'
import { refuseWhenStopped } from '../state/stop.js'
import { arrayField, loadState, saveState, withStateLock } from '../state/store.js'
import { checkedForRecord, refuse } from './check.js'
import type { MergeContext } from './context.js'
import { refuseOutsideEnforce } from './scope.js'

/** A full commit id: 40 hex digits, or 64 in a SHA-256 repository. */
const HEAD = /^([0-9a-f]{40}|[0-9a-f]{64})$/i

/** One merge to record before it is made. */
export interface MergeRequest {
  /** `<owner>/<repo>#<N>` */
  pr: string
  /** The full head commit to be merged. */
  head: string
  /** Who reviewed the head, and the outcome. */
  review: string
  /** Who checked the always-human list, and the outcome. */
  alwaysHuman: string
  /** A classifier results file, as `supervisor policy check --classifiers` takes. */
  classifiers?: string | undefined
}

/** Append records to the state, unless the stop switch was set since the caller last looked. */
export async function appendRecords(
  dir: string,
  command: string,
  records: JsonObject[],
): Promise<void> {
  await withStateLock(dir, async () => {
    await refuseWhenStopped(dir, command)
    const state = await loadState(dir)
    arrayField(state, 'mergeRecords').push(...records)
    await saveState(dir, state)
  })
}

/**
 * Record one autonomous merge before it is made, and return the record: the pull request, the head,
 * the rules that allowed it, the classifier results, the diff hits they cleared, the seats and who
 * filled them, pr-shepherd's readiness answer, the review, and the always-human check. Throws,
 * recording nothing, unless the policy check it runs itself allows the merge of that head.
 */
export async function recordMerge(request: MergeRequest, ctx: MergeContext): Promise<JsonObject> {
  // Refused before the check, which calls GitHub and pr-shepherd and so holds no lock, and again
  // under the lock that appends, so a stop set during the check still refuses.
  const command = 'supervisor merge record'
  await refuseWhenStopped(ctx.dir, command)
  const { pr, review, alwaysHuman } = request
  if (review.trim() === '') {
    refuse('--review must not be empty')
  }
  if (alwaysHuman.trim() === '') {
    refuse('--always-human must not be empty')
  }
  const ref = PULL_REF.exec(pr)
  if (!ref) {
    refuse(`--pr '${pr}' must look like owner/repo#N`)
  }
  if (!HEAD.test(request.head)) {
    refuse(`--head '${request.head}' must be a full commit id`)
  }
  refuseOutsideEnforce(ctx.loaded, `${ref[1]}/${ref[2]}`, 'merge-record')
  const head = request.head.toLowerCase()
  const allowed = await checkedForRecord(pr, head, request.classifiers, ctx)
  const record: JsonObject = {
    pr,
    head,
    at: ctx.now(),
    rules: allowed.rules,
    classifiers: allowed.classifiers,
    clearedHits: allowed.clearedHits,
    seats: allowed.seats,
    readiness: allowed.readiness,
    review,
    alwaysHuman,
  }
  let recorded = false
  try {
    await appendRecords(ctx.dir, command, [record])
    recorded = true
  } finally {
    await logCheck(ctx.dir, allowed.check, 'merge-record', ctx.now(), warnOnStderr, recorded)
  }
  return record
}
