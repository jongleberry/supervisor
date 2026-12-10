import { createPrShepherd } from 'pr-shepherd'
import type { ShepherdStack } from '../state/merge-stack.js'

/**
 * pr-shepherd's read of one native stack through its typed API, never its Markdown. It marks no
 * draft ready, merges nothing, and reads `.pr-shepherdrc.yml` from `cwd`.
 */
export const shepherdStack: ShepherdStack = async (pull, cwd) => {
  const result = await createPrShepherd({ cwd }).stack({
    refs: [pull],
    noAutoMarkReady: true,
    readyDelaySeconds: 0,
  })
  const layers = result.prs.flatMap((item) =>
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
          },
        ],
  )
  return { repository: result.repo, layers }
}
