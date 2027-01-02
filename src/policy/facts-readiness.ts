import { FactsError } from '../lib/gh-api.js'
import type { ShepherdAnswer, ShepherdStatus, StackHandoff } from '../shepherd/types.js'

/**
 * Whether pr-shepherd would merge this head now. The supervisor reads no check and no merge
 * state itself: pr-shepherd decides, from the repository's required checks, reviews and rules.
 */
export interface Readiness {
  ready: boolean
  /** pr-shepherd's action for the head. */
  action: string
  /** Why pr-shepherd chose it, or why its answer cannot count as ready. */
  summary?: string
  /** Set when the layer is only waiting on the stack merge (see {@link ShepherdAnswer}). */
  stackHandoff?: StackHandoff
}

/** Ask pr-shepherd whether `head` can merge. A failed call is a failed read, never "ready". */
export async function collectReadiness(
  status: ShepherdStatus,
  repository: string,
  number: number,
  head: string,
  cwd: string,
): Promise<Readiness> {
  const pull = `${repository}#${number}`
  let answer: ShepherdAnswer
  try {
    answer = await status(pull, cwd)
  } catch (err) {
    throw new FactsError(`pr-shepherd could not read ${pull}: ${(err as Error).message}`, {
      cause: err,
    })
  }
  if (answer.headSha === undefined) {
    return { ready: false, action: answer.action, summary: 'pr-shepherd did not report its head' }
  }
  if (answer.headSha.toLowerCase() !== head) {
    throw new FactsError(`${pull} got a new head while pr-shepherd read it`)
  }
  return {
    ready: answer.action === 'merge' || answer.stackReady === true,
    action: answer.action,
    ...(answer.log ? { summary: answer.log } : {}),
    ...(answer.stackHandoff ? { stackHandoff: answer.stackHandoff } : {}),
  }
}
