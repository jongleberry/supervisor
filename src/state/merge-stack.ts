import { parseArgs } from 'node:util'
import { need, TEXT, UsageError, type StateContext } from './context.js'
import type { JsonObject } from '../lib/json.js'
import { logCheck, logHold, warnOnStderr } from '../policylog/store.js'
import type { PullCheckResult } from '../policy/pull-check.js'
import { classifierFile, mergeCommand, quote, shape } from './merge-stack-command.js'
import { PULL_REF } from './late-review.js'
import { resolvePolicyFromConfig } from '../config/policy.js'
import { approvedReviews, trustedReviewer } from './merge-stack-review.js'
import { checkedForRecord } from './merge-check.js'
import { stackLayerHold, statusHold, trunkHold } from './merge-stack-hold.js'
import { refuseOutsideEnforce } from './merge-scope.js'
import { refuseWhenStopped } from './stop.js'
import { arrayField, loadState, saveState, StateError, withStateLock } from './store.js'

/** One layer of a native stack, as pr-shepherd reads it from the forge. */
export interface StackLayer {
  pr: number
  state: string
  /** 1 is the layer on the trunk. */
  position: number
  headRefName: string
  headRefOid: string
  baseRefName: string
  /** The stack's number and its trunk. */
  stack: number
  stackBase: string
  /** pr-shepherd verified a current READY receipt for this head. */
  readyReceipt: boolean
  /** The transport or transports the receipt was looked for over, for the refusal's account. */
  receiptRead: string
  /** Queue membership and removal were read from a source that has them (GraphQL, not REST). */
  queueKnown: boolean
  /** The layer is in the merge queue now. */
  inMergeQueue: boolean
  /** The layer carries a merge-queue removal that no one-PR session has acknowledged. */
  queueRemoval: boolean
}

/** Reads the layers of the stack of `owner/repo#N`, with `cwd` a checkout of that repository. */
export type ShepherdStack = (
  pull: string,
  cwd: string,
) => Promise<{ repository: string; layers: StackLayer[] }>

const command = 'supervisor state merge-stack'

function refuse(message: string, cause?: unknown): never {
  throw new StateError(`merge-stack: ${message}`, { cause })
}

/**
 * The stack bottom-up, the way pr-shepherd builds its own merge guard: `all` keeps merged layers
 * (its prefix lists them), `layers` are the open ones that get checked and recorded. Refused unless
 * `pr` is an open layer, the layers are one stack, and none is closed without merging.
 */
async function openLayers(pr: string, ctx: StateContext) {
  // pr-shepherd reads its config from the target checkout, as the per-layer check does.
  const [, owner, repo] = PULL_REF.exec(pr)!
  const { repoDir } = await resolvePolicyFromConfig(ctx.env, process.cwd(), `${owner}/${repo}`)
  const cwd = repoDir ?? process.cwd()
  const read = await ctx.shepherdStack(pr, cwd)
  const all = [...read.layers].sort((a, b) => a.position - b.position)
  const layers = all.filter((layer) => layer.state === 'OPEN')
  const [bottom] = layers
  if (bottom === undefined) refuse(`${pr} is in no open native stack`)
  const one = all.every((l) => l.stack === bottom.stack && l.stackBase === bottom.stackBase)
  const listed = layers.some((l) => `${read.repository}#${l.pr}`.toLowerCase() === pr.toLowerCase())
  if (!one || !listed) refuse(`${pr} is not one of the open layers of one native stack`)
  const off = trunkHold(bottom)
  if (off !== undefined) {
    const [ref, head] = [`${read.repository}#${bottom.pr}`, bottom.headRefOid.toLowerCase()]
    await logHold(ctx.dir, ref, head, ctx.now(), off, warnOnStderr)
    refuse(`${pr} is held, so nothing is recorded: ${off}`)
  }
  if (all.some((l) => l.state !== 'OPEN' && l.state !== 'MERGED')) {
    refuse(`${pr} has a layer closed without merging, which pr-shepherd will not merge past`)
  }
  return { repository: read.repository, layers, all, cwd }
}

/**
 * Record every open layer of one native stack, each at its live head, once the trusted reviewer has
 * approved every layer's head, with the check `merge-record` runs, then print the one `pr-shepherd apply merge` that lands the stack only while every layer is
 * still at the head that was recorded. The attended session runs that command; this one merges
 * nothing. No record is written unless every layer passes and the stack is unchanged.
 */
export async function mergeStack(args: string[], ctx: StateContext): Promise<number> {
  await refuseWhenStopped(ctx.dir, command)
  const flags = ['pr', 'always-human'] as const
  const options = {
    ...Object.fromEntries(flags.map((flag) => [flag, TEXT])),
    classifiers: TEXT,
    reviewer: TEXT,
  }
  const { values } = parseArgs({ args, options }) as { values: Record<string, string | undefined> }
  const [pr, alwaysHuman] = flags.map((flag) => {
    const value = need(values[flag], flag).trim()
    if (value === '') {
      throw new UsageError(`--${flag} must not be empty`)
    }
    return value
  }) as [string, string]
  const ref = PULL_REF.exec(pr)
  if (!ref) {
    refuse(`--pr '${pr}' must look like owner/repo#N`)
  }
  refuseOutsideEnforce(ctx.loaded, `${ref[1]}/${ref[2]}`, 'merge-stack')
  const { repository, layers, all, cwd } = await openLayers(pr, ctx)
  const reviewer = await trustedReviewer(values.reviewer?.trim(), ctx)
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
      const file = await classifierFile(values.classifiers, layer.pr)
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
    await withStateLock(ctx.dir, async () => {
      await refuseWhenStopped(ctx.dir, command)
      const state = await loadState(ctx.dir)
      arrayField(state, 'mergeRecords').push(...records)
      await saveState(ctx.dir, state)
    })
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
  ctx.print({ stack: layers.at(-1)!.stack, records, merge, command: merge.map(quote).join(' ') })
  return 0
}
