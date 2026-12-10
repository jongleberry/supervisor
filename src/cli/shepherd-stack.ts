import { createPrShepherd } from 'pr-shepherd'
import type { ShepherdStack, StackLayer } from '../state/merge-stack.js'

type Result = Awaited<ReturnType<ReturnType<typeof createPrShepherd>['stack']>>
type Transport = 'rest' | 'graphql'

/** The transport a stack read used: pr-shepherd marks only a REST read. */
const transportOf = (result: Result): Transport =>
  result.transport === 'rest' ? 'rest' : 'graphql'

function layersOf(result: Result, transport: Transport): StackLayer[] {
  return result.prs.flatMap((item) =>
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
            receiptRead: transport,
          },
        ],
  )
}

const same = (a: StackLayer, b: StackLayer) =>
  a.pr === b.pr &&
  a.headRefOid === b.headRefOid &&
  a.headRefName === b.headRefName &&
  a.baseRefName === b.baseRefName &&
  a.stack === b.stack &&
  a.stackBase === b.stackBase

/**
 * A READY receipt hashes what its pass read, and a REST read and a GraphQL read hash differently.
 * `apply merge` reads over REST and then GraphQL, so a layer whose receipt this read cannot verify
 * is read again over the other transport. The second read counts only for the same layer (same
 * number, head, branches and stack); queue evidence from either read holds the layer.
 */
function combine(first: StackLayer[], second: StackLayer[], other: Transport): StackLayer[] {
  return first.map((layer) => {
    const match = second.find((candidate) => same(layer, candidate))
    if (match === undefined)
      return { ...layer, receiptRead: `${layer.receiptRead} (${other}: layer changed)` }
    return {
      ...layer,
      readyReceipt: layer.readyReceipt || match.readyReceipt,
      inMergeQueue: layer.inMergeQueue || match.inMergeQueue,
      queueRemoval: layer.queueRemoval || match.queueRemoval,
      receiptRead: `${layer.receiptRead} and ${other}`,
    }
  })
}

/**
 * pr-shepherd's read of one native stack through its typed API, never its Markdown. It marks no
 * draft ready, merges nothing, and reads `.pr-shepherdrc.yml` from `cwd`.
 */
export const shepherdStack: ShepherdStack = async (pull, cwd) => {
  const shepherd = createPrShepherd({ cwd })
  const read = (transport?: Transport) =>
    shepherd.stack({
      refs: [pull],
      noAutoMarkReady: true,
      readyDelaySeconds: 0,
      ...(transport === undefined ? {} : { transport }),
    })
  const first = await read()
  const used = transportOf(first)
  const layers = layersOf(first, used)
  if (!layers.some((layer) => layer.state === 'OPEN' && !layer.readyReceipt)) {
    return { repository: first.repo, layers }
  }
  const other: Transport = used === 'rest' ? 'graphql' : 'rest'
  try {
    const second = await read(other)
    return { repository: first.repo, layers: combine(layers, layersOf(second, other), other) }
  } catch {
    // The other transport could not be read, so the receipt stays unproven; say which was used.
    const unread = layers.map((layer) => ({
      ...layer,
      receiptRead: `${used} (the ${other} read failed)`,
    }))
    return { repository: first.repo, layers: unread }
  }
}
