import { createPrShepherd } from 'pr-shepherd'
import type { ShepherdStatus } from '../policy/facts-readiness.js'
import { shepherdReason, stackHandoff } from './shepherd-reason.js'

/**
 * pr-shepherd's read-only `status`: one tick that makes no GitHub mutation and writes no local
 * state. It reads `.pr-shepherdrc.yml` from `cwd` and merges nothing, whatever it answers.
 *
 * With `merge: true`, a layer of a native stack always answers `triage` ("merge through the stack"),
 * so it can never be ready one PR at a time. `stackMerge` (`merge-stack` only) asks without `merge`
 * for a layer of a native stack instead: every other check still runs the same way, and a layer that
 * passes them all answers `cancel` for `ready-delay-elapsed`. That one answer, on an unblocked layer,
 * is marked `stackReady`; the answer's own `action` stays `cancel`. GitHub's BLOCKED state does not
 * qualify, and neither does an active auto-merge request or queue entry: the merge path holds those
 * too. Any other answer, and any PR outside a stack, is never `stackReady`.
 */
export const shepherdStatus: ShepherdStatus = async (pull, cwd, options) => {
  const stackMerge = options?.stackMerge === true
  const result = await createPrShepherd({ cwd }).status({
    pr: pull,
    merge: !stackMerge,
    readyDelaySeconds: 0,
  })
  const layer = stackMerge && result.mergeRequirements?.stack !== undefined
  const asked = layer && result.action === 'cancel' && result.reason === 'ready-delay-elapsed'
  // With `merge`, pr-shepherd waits on a layer whose auto-merge request or queue entry is active
  // (unless a removal is acknowledged); without `merge` it skips that check, so repeat it here.
  const queue = result.mergeQueue
  const activeMerge =
    queue !== undefined &&
    (queue.inQueue || (queue.autoMergeRequest !== undefined && queue.removalAcknowledged !== true))
  const stackReady = asked && result.mergeStatus !== 'BLOCKED' && !activeMerge
  const held = asked && activeMerge ? ACTIVE_MERGE : undefined
  const source = reasonSource(result)
  const reason = stackReady ? STACK_READY : shepherdReason(source)
  const log = held === undefined ? reason : [held, reason].filter(Boolean).join('; ')
  const handoff = stackHandoff(source)
  return {
    action: result.action,
    ...(handoff === undefined ? {} : { stackHandoff: handoff }),
    ...(stackReady ? { stackReady: true as const } : {}),
    ...(held === undefined ? {} : { activeMerge: true as const }),
    ...(result.headSha === undefined ? {} : { headSha: result.headSha }),
    ...(log === undefined ? {} : { log }),
  }
}

const STACK_READY =
  'a native stack layer pr-shepherd, asked without the one-PR merge guard, finds nothing holding'
const ACTIVE_MERGE =
  'an auto-merge request or merge-queue entry is already active on this layer, so it is held'

function reasonSource(result: Awaited<ReturnType<ReturnType<typeof createPrShepherd>['status']>>) {
  return {
    action: result.action,
    pr: result.pr,
    repo: result.repo,
    ...('log' in result ? { log: result.log } : {}),
    ...('triage' in result ? { triage: result.triage } : {}),
    ...('escalate' in result ? { escalate: result.escalate } : {}),
    ...(result.mergeRequirements ? { mergeRequirements: result.mergeRequirements } : {}),
  }
}
