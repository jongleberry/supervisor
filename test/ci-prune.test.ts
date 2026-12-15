import { describe, expect, it } from 'vitest'
import { addRows, emptyLedger, MAX_ROWS, prune, type LedgerRow } from '../src/ci/ledger.js'

const NOW = new Date('2026-11-20T00:00:00Z')

function row(fields: Partial<LedgerRow> = {}): LedgerRow {
  return {
    repository: 'acme/widgets',
    workflow: 'CI',
    job: 'test',
    runId: 1,
    runAttempt: 1,
    headSha: 'a'.repeat(40),
    branch: 'main',
    conclusion: 'success',
    completedAt: '2026-11-19T00:00:00Z',
    ...fields,
  }
}

describe('ci ledger pruning keeps whole runs', () => {
  it('keeps a failed attempt with its retry at the retention boundary, and drops an old run whole', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ runId: 1, runAttempt: 1, conclusion: 'failure', completedAt: '2026-11-05T00:00:00Z' }),
      row({ runId: 1, runAttempt: 2, completedAt: '2026-11-07T00:00:00Z' }),
      row({ runId: 2, completedAt: '2026-11-04T00:00:00Z' }),
    ])
    prune(ledger, NOW, 14)
    expect(ledger.rows.map((item) => `${item.runId}:${item.runAttempt}`)).toEqual(['1:1', '1:2'])
  })

  it('drops whole oldest runs at the row cap, so a retry never outlives its failed attempt', () => {
    const ledger = emptyLedger()
    const at = (i: number) => new Date(NOW.getTime() - (MAX_ROWS - i) * 1000).toISOString()
    // Run 1 is the oldest run by its failed attempt but its retry is newer than the rest's first.
    addRows(ledger, [
      row({ runId: 1, runAttempt: 1, conclusion: 'failure', completedAt: at(-5) }),
      row({ runId: 1, runAttempt: 2, completedAt: at(2) }),
    ])
    addRows(
      ledger,
      Array.from({ length: MAX_ROWS - 1 }, (_, i) => row({ runId: i + 10, completedAt: at(i) })),
    )
    prune(ledger, NOW, 14)
    expect(ledger.rows).toHaveLength(MAX_ROWS)
    const kept = ledger.rows.filter((item) => item.runId === 1).map((item) => item.runAttempt)
    expect(kept).toEqual([1, 2])
    expect(ledger.rows.some((item) => item.runId === 10)).toBe(false)
  })

  it('prunes older runs but keeps the last nine days above the 50,000-row target', () => {
    const ledger = emptyLedger()
    const older = row({ runId: 2, completedAt: '2026-11-10T23:59:59.999Z' })
    const boundary = row({ runId: 3, completedAt: '2026-11-11T00:00:00.000Z' })
    ledger.rows = [
      boundary,
      older,
      ...Array.from({ length: 50_000 }, (_, i) => row({ job: `job-${i}` })),
    ]
    prune(ledger, NOW, 14)
    expect(ledger.rows).toHaveLength(50_001)
    expect(ledger.rows[0]).toEqual(boundary)
    expect(ledger.evictedThrough).toEqual({ 'acme/widgets': older.completedAt })
  })

  it('records the gap even when one recent run alone exceeds the hard cap', () => {
    const ledger = emptyLedger()
    ledger.rows = Array.from({ length: MAX_ROWS + 1 }, (_, i) => row({ job: `job-${i}` }))
    prune(ledger, NOW, 14)
    expect(ledger.rows).toHaveLength(0)
    expect(ledger.evictedThrough).toEqual({ 'acme/widgets': '2026-11-19T00:00:00Z' })
  })
})
