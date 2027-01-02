import { FactsError } from '../lib/gh-api.js'

/** A native stack layer pr-shepherd handed to the stack merge: the stack PR, the layer and the size. */
export interface StackHandoff {
  stack: number
  layer: number
  of: number
}

/** The part of pr-shepherd's `status` answer that the policy reads. */
export interface ShepherdAnswer {
  /** What pr-shepherd would do next: `merge`, `wait`, `triage`, `escalate` and so on. */
  action: string
  /** The head pr-shepherd evaluated. Absent when GitHub did not report it. */
  headSha?: string
  /** pr-shepherd's one-line account of why it chose the action, when it gave one. */
  log?: string
  /**
   * Only `merge-stack` can get this: asked without the one-PR merge guard, pr-shepherd found
   * nothing holding this native stack layer. `action` stays what pr-shepherd answered.
   */
  stackReady?: true
  /**
   * Set only when pr-shepherd answered the one-PR stack refusal by itself (nothing else pending):
   * the layer belongs to `supervisor state merge-stack`. Never set from `log` text.
   */
  stackHandoff?: StackHandoff
  /**
   * Only `merge-stack` can get this: the layer would be ready but an auto-merge request or a
   * merge-queue entry is already active on it, so `stackReady` is not set.
   */
  activeMerge?: true
}

/**
 * Asks pr-shepherd, read-only, about one pull request: `owner/repo#N`, with `cwd` a checkout
 * of that repository, where pr-shepherd reads its config. Tests replace it so nothing is read.
 */
export type ShepherdStatus = (
  pull: string,
  cwd: string,
  options?: ShepherdStatusOptions,
) => Promise<ShepherdAnswer>

export interface ShepherdStatusOptions {
  /**
   * Only `merge-stack` sets this: judge a native stack layer on everything but the one-PR merge
   * guard, answering `merge` when the layer is otherwise ready. A PR outside a stack never answers
   * `merge` this way.
   */
  stackMerge?: boolean
}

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
