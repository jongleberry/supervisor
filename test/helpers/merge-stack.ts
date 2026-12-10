import type { StackLayer } from '../../src/state/merge-stack.js'

export const REPO = 'example-org/example-repo'
export const sha = (c: string) => c.repeat(40)
export const layer = (
  pr: number,
  position: number,
  extra: Partial<StackLayer> = {},
): StackLayer => ({
  pr,
  state: 'OPEN',
  position,
  headRefName: `branch-${pr}`,
  headRefOid: sha('abc'[position - 1] ?? 'd'),
  baseRefName: position === 1 ? 'main' : `branch-${pr - 1}`,
  stack: 3,
  stackBase: 'main',
  readyReceipt: true,
  receiptRead: 'graphql',
  queueKnown: true,
  inMergeQueue: false,
  queueRemoval: false,
  ...extra,
})
export const STACK = () => [layer(7, 1), layer(8, 2), layer(9, 3)]
export const ALLOWED = {
  rules: [{ purpose: 'p', sourceFile: 'f' }],
  classifiers: {},
  clearedHits: [],
  seats: [],
  readiness: { ready: true, action: 'merge' },
  /** The check itself, as the policy log keeps it. */
  check: {
    pull: { repository: REPO, number: 7, head: 'a'.repeat(40) },
    nextStep: { action: 'merge' },
    policyNextStep: { action: 'merge' },
    files: [],
    seats: [],
    classifiers: {},
    clearedHits: [],
    blockers: [],
    authorOnlyWarnings: [],
    uncoveredFiles: [],
    readiness: { ready: true, action: 'merge' },
  },
}
export const WHO = ['--reviewer', 'reviewer', '--always-human', 'clear, checker']

/** pr-shepherd's read-only answer for a layer that is still ready, as merge-stack asks at the final read. */
export const stackReady = async () => ({ action: 'cancel', stackReady: true as const })
