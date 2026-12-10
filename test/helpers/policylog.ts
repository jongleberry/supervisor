import type { PullCheckResult } from '../../src/policy/pull-check.js'

export const HEAD = 'a'.repeat(40)
export const AT = '2026-01-02T03:04:05Z'

export function checkOf(changes: Record<string, unknown> = {}): PullCheckResult {
  return {
    files: [
      {
        file: 'a.ts',
        rules: [
          {
            purpose: 'Source',
            sourceFile: 'approvals.yml',
            overrideIndex: 1,
            verdict: { claude: 'approves' },
          },
          {
            purpose: 'Source',
            sourceFile: 'approvals.yml',
            overrideIndex: 1,
            verdict: { claude: 'approves' },
          },
        ],
      },
      {
        file: 'b.ts',
        rules: [
          {
            purpose: 'Docs',
            sourceFile: 'approvals.yml',
            overrideIndex: null,
            verdict: { claude: 'blocks' },
            stoppedAt: { override: 2, missing: ['repo/size'] },
          },
        ],
        ifNotRead: [{ purpose: 'Infra', sourceFile: 'infra.yml', missing: ['repo/infra'] }],
      },
    ],
    seats: [
      { count: 1, from: ['humans'], filledBy: [], remaining: 1, authorOnly: false },
      { count: 1, from: ['humans'], filledBy: [], remaining: 1, authorOnly: false },
      { count: 2, from: ['bots'], filledBy: ['bot-one'], remaining: 1, authorOnly: true },
    ],
    uncoveredFiles: ['c.ts'],
    authorOnlyWarnings: ['only the author'],
    nextStep: { action: 'escalate', reason: 'a seat needs a person' },
    policyNextStep: { action: 'escalate', reason: 'a seat needs a person' },
    pull: { repository: 'example-org/example-repo', number: 7, head: HEAD },
    readiness: { ready: false, action: 'wait', summary: 'checks pending' },
    blockers: [],
    classifiers: {
      'repo/size': { status: 'complete', value: 'small', reason: 'x'.repeat(600) },
      'repo/plain': { status: 'complete', value: 'yes' },
    },
    clearedHits: [
      { key: 'k1', rule: 'r1', file: 'a.ts', line: 3, text: 'secret', reason: 'safe' },
      { key: 'k2', rule: 'r2', file: 'b.ts' },
    ],
    ...changes,
  } as unknown as PullCheckResult
}
