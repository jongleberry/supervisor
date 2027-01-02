import { createPrShepherd } from 'pr-shepherd'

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

type Result = Awaited<ReturnType<ReturnType<typeof createPrShepherd>['stack']>>
type Transport = 'rest' | 'graphql'

/** The transport a stack read used. A REST read is marked on the result, or, when REST was configured, on its rows. */
const transportOf = (result: Result): Transport =>
  result.transport === 'rest' || result.prs.some((item) => item.transport === 'rest')
    ? 'rest'
    : 'graphql'

/**
 * pr-shepherd's read of one native stack through its typed API, never its Markdown. It marks no
 * draft ready, merges nothing, and reads `.pr-shepherdrc.yml` from `cwd`.
 *
 * This is the only stack read. pr-shepherd 3.1.1 has no read-only stack call: `stack()` is an
 * iterate tick that may apply the repository's comment-minimization and thread-resolution rules,
 * and its read-only scope is internal. So a second read over the other transport, to find a receipt
 * or the queue state a REST read omits, is never made; the layer is held with the transport named
 * (`stackLayerHold`), and the operator reruns pr-shepherd over the transport that is needed.
 */
export const shepherdStack: ShepherdStack = async (pull, cwd) => {
  const result = await createPrShepherd({ cwd }).stack({
    refs: [pull],
    noAutoMarkReady: true,
    readyDelaySeconds: 0,
  })
  const transport = transportOf(result)
  const layers: StackLayer[] = result.prs.flatMap((item) =>
    item.stack === undefined
      ? []
      : [
          {
            pr: item.pr,
            state: item.state,
            position: item.stack.position,
            headRefName: item.headRefName,
            headRefOid: item.headRefOid,
            baseRefName: item.baseRefName,
            stack: item.stack.number,
            stackBase: item.stack.baseRefName,
            readyReceipt: item.readyReceipt === true,
            inMergeQueue: item.isInMergeQueue === true,
            queueRemoval: item.queueRemoval !== undefined,
            // A REST row omits queue membership and removal, so only GraphQL knows them.
            queueKnown: transport === 'graphql',
            receiptRead: transport,
          },
        ],
  )
  return { repository: result.repo, layers }
}
