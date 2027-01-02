import { describe, expect, it } from 'vitest'
import { triageSummary } from '../src/shepherd/triage-summary.js'

describe('triageSummary', () => {
  it('names the ids of each kind of item and caps long lists', () => {
    expect(
      triageSummary({
        threads: [{ id: 't1' }],
        reviewSummaryIds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'],
      }),
    ).toBe(
      'triage items: review threads: t1; review summaries to minimize: r1, r2, r3, r4, r5, and 2 more',
    )
    expect(triageSummary({ resolutionOnlyThreads: [{ id: 'x' }] })).toContain(
      'threads to resolve: x',
    )
  })

  it('says nothing when there are no items', () => {
    expect(triageSummary({})).toBeUndefined()
  })
})
