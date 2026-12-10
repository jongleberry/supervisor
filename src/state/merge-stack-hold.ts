import type { StackLayer } from './merge-stack.js'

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
