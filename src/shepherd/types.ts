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
   * the layer belongs to `supervisor merge stack`. Never set from `log` text.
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
