import type { ShepherdAnswer } from '../policy/facts-readiness.js'
import type { StackLayer } from '../shepherd/stack.js'

/**
 * What pr-shepherd's own merge path holds a layer for, which its read-only `status` (asked without
 * `merge`) does not check, so `merge-stack` reads it from the stack projection: a layer whose queue
 * state is unknown, one already in the merge queue, one removed from it with the removal not acknowledged, and one without a current
 * READY receipt (`apply merge` refuses a stack with a layer that has none, and `status` cannot write it).
 * Undefined when nothing holds the layer.
 */
export function stackLayerHold(layer: StackLayer): string | undefined {
  if (!layer.queueKnown) {
    return `its merge-queue state is unknown: pr-shepherd read the stack over REST, which omits it, and reading it again over GraphQL would run a stack tick that can change review state on GitHub, so that is not done; set pr-shepherd's GitHub transport so the stack reads over GraphQL and run merge-stack again`
  }
  if (layer.inMergeQueue) {
    return 'it is already in the merge queue; wait for the queue instead of recording another merge'
  }
  if (layer.queueRemoval) {
    return 'it was removed from the merge queue and the removal is not acknowledged; run a normal pr-shepherd pass on it first'
  }
  if (!layer.readyReceipt) {
    return `pr-shepherd holds no current READY receipt for it, looked for over ${layer.receiptRead} (a review or check changed since its last pass, or the pass ran over the other transport, which merge-stack does not read); run a normal non-merge pr-shepherd pass on it first, over ${layer.receiptRead}`
  }
  return undefined
}

/**
 * pr-shepherd's `apply merge` refuses a bottom open layer that is not on the stack's trunk (a partly
 * merged stack whose lowest open layer still targets its merged parent), so no record is written.
 */
export function trunkHold(bottom: StackLayer): string | undefined {
  if (bottom.baseRefName === bottom.stackBase) return undefined
  return `#${bottom.pr} targets ${bottom.baseRefName}, not the trunk ${bottom.stackBase}; wait until it is retargeted`
}

/**
 * The final read's own status of a layer: pr-shepherd (asked without the one-PR merge guard) must
 * still find it ready at the head that was checked. This is where an auto-merge request turned on
 * since the first check shows, which the stack projection does not carry, as does any CI or review
 * change. Undefined when it still does.
 */
export function statusHold(answer: ShepherdAnswer, head: string): string | undefined {
  if (answer.headSha !== undefined && answer.headSha.toLowerCase() !== head.toLowerCase()) {
    return `pr-shepherd read it at ${answer.headSha}, not the checked head ${head}`
  }
  if (answer.stackReady === true) return undefined
  const why = answer.log ? `: ${answer.log}` : ''
  return `pr-shepherd no longer finds it ready at the final read (its action is ${answer.action}${why}); an active auto-merge request, a CI or review change can cause this`
}
