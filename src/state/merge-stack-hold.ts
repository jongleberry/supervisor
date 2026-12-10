import type { StackLayer } from './merge-stack.js'

/**
 * What pr-shepherd's own merge path holds a layer for, which its read-only `status` (asked without
 * `merge`) does not check, so `merge-stack` reads it from the stack projection: a layer already in
 * the merge queue (or whose queue state is unknown), one removed from it with the removal not acknowledged, and one without a current
 * READY receipt (`apply merge` refuses a stack with a layer that has none, and `status` cannot write it).
 * Undefined when nothing holds the layer.
 */
export function stackLayerHold(layer: StackLayer): string | undefined {
  if (!layer.queueKnown) {
    return 'its merge-queue state could not be read: pr-shepherd read it over REST, which omits it, and the GraphQL read did not answer; retry when GraphQL is available'
  }
  if (layer.inMergeQueue) {
    return 'it is already in the merge queue; wait for the queue instead of recording another merge'
  }
  if (layer.queueRemoval) {
    return 'it was removed from the merge queue and the removal is not acknowledged; run a normal pr-shepherd pass on it first'
  }
  if (!layer.readyReceipt) {
    return `pr-shepherd holds no current READY receipt for it, looked for over ${layer.receiptRead} (a review or check changed since its last pass, or the pass ran over another transport); run a normal non-merge pr-shepherd pass on it first, over that transport`
  }
  return undefined
}
