import type { JsonObject } from '../lib/json.js'
import type { PullCheckResult } from '../policy/pull-check.js'
import { logCheck, logHold, warnOnStderr } from '../policylog/store.js'
import type { StackLayer } from '../shepherd/stack.js'
import { PULL_REF } from '../state/late-review.js'
import { refuseWhenStopped } from '../state/stop.js'
import { StateError } from '../state/store.js'
import { checkedForRecord } from './check.js'
import type { MergeContext } from './context.js'
import { appendRecords } from './record.js'
import { refuseOutsideEnforce } from './scope.js'
import { classifierFile, mergeCommand, quote, shape } from './stack-command.js'
import { stackLayerHold, statusHold } from './stack-hold.js'
import { openLayers, refuse } from './stack-layers.js'
import { approvedReviews, trustedReviewer } from './stack-review.js'

const command = 'supervisor merge stack'

/** One native stack to record before it is merged. */
export interface StackMergeRequest {
  /** Any open layer, as `<owner>/<repo>#<N>`. */
  pr: string
  /** Who checked the always-human list, and the outcome. */
  alwaysHuman: string
  /** The account whose approval counts; `finalReview.reviewer` of the config when absent. */
  reviewer?: string | undefined
  /** A directory of `<N>.json` classifier results files. */
  classifiers?: string | undefined
}

/** The records written, and the one command that merges the stack at the recorded heads. */
export interface StackMerge {
  stack: number
  records: JsonObject[]
  /** The command as an argument list. */
  merge: string[]
  /** The same command, quoted for a shell. */
  command: string
}

/**
 * Record every open layer of one native stack, each at its live head, once the trusted reviewer has
 * approved every layer's head, with the check `recordMerge` runs, then return the one `pr-shepherd apply merge` that lands the stack only while every layer is
 * still at the head that was recorded. The attended session runs that command; this one merges
 * nothing. No record is written unless every layer passes and the stack is unchanged.
 */
export async function recordStackMerge(
  request: StackMergeRequest,
  ctx: MergeContext,
): Promise<StackMerge> {
  await refuseWhenStopped(ctx.dir, command)
  const { pr, alwaysHuman } = request
  if (alwaysHuman.trim() === '') {
    refuse('--always-human must not be empty')
  }
  const ref = PULL_REF.exec(pr)
  if (!ref) {
    refuse(`--pr '${pr}' must look like owner/repo#N`)
  }
  refuseOutsideEnforce(ctx.loaded, `${ref[1]}/${ref[2]}`, 'merge-stack')
  const { repository, layers, all, cwd } = await openLayers(pr, ctx)
  const reviewer = await trustedReviewer(request.reviewer, ctx)
  const reviews = await approvedReviews(repository, layers, reviewer, ctx)
  const records: JsonObject[] = []
  const checks: Array<{ check: PullCheckResult; at: string }> = []
  let recorded = false
  // A hold is logged after the passing checks it overrules (time order).
  let held: { ref: string; head: string; at: string; reason: string } | undefined
  const holdAtFinalRead = (ref: string, layer: StackLayer, hold: string | undefined): void => {
    if (hold === undefined) return
    held = { ref, head: layer.headRefOid.toLowerCase(), at: ctx.now(), reason: hold }
    refuse(`${ref} is held at the final read, so no layer is recorded: ${hold}`)
  }
  try {
    for (const layer of layers) {
      const ref = `${repository}#${layer.pr}`
      const head = layer.headRefOid.toLowerCase()
      const file = await classifierFile(request.classifiers, layer.pr)
      try {
        const hold = stackLayerHold(layer)
        if (hold !== undefined) {
          held = { ref, head, at: ctx.now(), reason: hold }
          throw new StateError(hold)
        }
        const { rules, classifiers, clearedHits, seats, readiness, check } = await checkedForRecord(
          ref,
          head,
          file,
          ctx,
          reviewer,
          'merge-stack',
        )
        const at = ctx.now()
        checks.push({ check, at })
        const review = reviews.get(layer.pr)!
        records.push({
          pr: ref,
          head,
          at,
          rules,
          classifiers,
          clearedHits,
          seats,
          readiness,
          review,
          alwaysHuman,
        })
      } catch (error) {
        refuse(`${ref} is refused, so no layer is recorded: ${(error as Error).message}`, error)
      }
    }
    // A review dismissed since the first read must not be recorded: read the approvals again.
    await approvedReviews(repository, layers, reviewer, ctx)
    // The stack projection has no auto-merge request, so ask pr-shepherd (read-only) again for each
    // layer. These polls come first: the stack read after them is what proves no layer moved.
    for (const layer of layers) {
      const ref = `${repository}#${layer.pr}`
      const answer = await ctx.shepherdStatus(ref, cwd, { stackMerge: true })
      holdAtFinalRead(ref, layer, statusHold(answer, layer.headRefOid))
    }
    // Last forge read before persisting: the stack must still be the one that was checked.
    const final = await openLayers(pr, ctx)
    if (shape(final.all) !== shape(all)) {
      refuse(
        'the stack changed (a layer added, removed or pushed) during the check; nothing recorded',
      )
    }
    // Readiness can change without a push (a dequeue, a CI rerun): hold on what the final read says.
    for (const layer of final.layers) {
      holdAtFinalRead(`${repository}#${layer.pr}`, layer, stackLayerHold(layer))
    }
    await appendRecords(ctx.dir, command, records)
    recorded = true
  } finally {
    for (const { check, at } of checks) {
      await logCheck(ctx.dir, check, 'merge-stack', at, warnOnStderr, recorded)
    }
    if (held !== undefined) {
      await logHold(ctx.dir, held.ref, held.head, held.at, held.reason, warnOnStderr)
    }
  }
  const merge = mergeCommand(repository, all)
  return { stack: layers.at(-1)!.stack, records, merge, command: merge.map(quote).join(' ') }
}
