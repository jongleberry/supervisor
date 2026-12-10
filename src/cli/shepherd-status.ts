import { createPrShepherd } from 'pr-shepherd'
import type { ShepherdStatus } from '../policy/facts-readiness.js'
import { shepherdReason } from './shepherd-reason.js'

/**
 * pr-shepherd's read-only `status`: one tick that makes no GitHub mutation and writes no local
 * state. It reads `.pr-shepherdrc.yml` from `cwd` and merges nothing, whatever it answers.
 *
 * With `merge: true`, a layer of a native stack always answers `triage` ("merge through the stack"),
 * so it can never be ready one PR at a time. `stackMerge` (`merge-stack` only) asks without `merge`
 * for a layer of a native stack instead: every other check still runs the same way, and a layer that
 * passes them all answers `cancel` for `ready-delay-elapsed`. That one answer, on an unblocked layer,
 * counts as `merge`. GitHub's BLOCKED state does not: the merge path holds such a layer too. Any
 * other answer, and any PR outside a stack, keeps its own action, which is never `merge`.
 */
export const shepherdStatus: ShepherdStatus = async (pull, cwd, options) => {
  const stackMerge = options?.stackMerge === true
  const result = await createPrShepherd({ cwd }).status({
    pr: pull,
    merge: !stackMerge,
    readyDelaySeconds: 0,
  })
  const stackReady =
    stackMerge &&
    result.action === 'cancel' &&
    result.reason === 'ready-delay-elapsed' &&
    result.mergeRequirements?.stack !== undefined &&
    result.mergeStatus !== 'BLOCKED'
  const action = stackReady ? 'merge' : result.action
  const log = action === 'merge' ? undefined : shepherdReason(reasonSource(result))
  return {
    action,
    ...(result.headSha === undefined ? {} : { headSha: result.headSha }),
    ...(log === undefined ? {} : { log }),
  }
}

function reasonSource(result: Awaited<ReturnType<ReturnType<typeof createPrShepherd>['status']>>) {
  return {
    pr: result.pr,
    repo: result.repo,
    ...('log' in result ? { log: result.log } : {}),
    ...('triage' in result ? { triage: result.triage } : {}),
    ...('escalate' in result ? { escalate: result.escalate } : {}),
    ...(result.mergeRequirements ? { mergeRequirements: result.mergeRequirements } : {}),
  }
}
