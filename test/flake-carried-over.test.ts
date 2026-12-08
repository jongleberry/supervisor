import { describe, expect, it } from 'vitest'
import { addRows, emptyLedger, type LedgerRow } from '../src/ci/ledger.js'
import { flakeStatus } from '../src/flake/status.js'

const query = { repository: 'o/r', workflow: 'ci.yml', job: 'test', threshold: 1, exclude: [] }

function row(fields: Partial<LedgerRow>): LedgerRow {
  return {
    repository: 'o/r',
    workflow: 'CI',
    job: 'test',
    runId: 1,
    runAttempt: 1,
    headSha: 'a'.repeat(40),
    branch: 'main',
    conclusion: 'failure',
    completedAt: '2026-11-01T08:00:00Z',
    ...fields,
  }
}

describe('a job that failed and was not re-run keeps its failure', () => {
  it('counts the earlier attempt failure when a later attempt re-ran only other jobs', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({}),
      row({
        runAttempt: 2,
        job: 'lint',
        conclusion: 'success',
        completedAt: '2026-11-01T09:00:00Z',
      }),
      row({ runId: 2, conclusion: 'success', completedAt: '2026-11-01T07:00:00Z' }),
    ])
    const status = flakeStatus(ledger, query)
    expect(status.lastFailure).toMatchObject({ runId: 1, kind: 'failure' })
    expect(status.closable).toBe(false)
  })

  it('carries the newest earlier row across several later attempts', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ conclusion: 'success' }),
      row({ runAttempt: 2, completedAt: '2026-11-01T09:00:00Z' }),
      row({ runAttempt: 3, job: 'lint', conclusion: 'success' }),
    ])
    expect(flakeStatus(ledger, query).lastFailure).toMatchObject({ at: '2026-11-01T09:00:00Z' })
  })

  it('dates a pass by its own job, not by a sibling that finished after the failure', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ runId: 1, conclusion: 'success', completedAt: '2026-11-01T08:00:00Z' }),
      row({ runId: 1, job: 'lint', completedAt: '2026-11-01T11:00:00Z' }),
      row({ runId: 2, completedAt: '2026-11-01T10:00:00Z' }),
      row({ runId: 2, job: 'lint', conclusion: 'success', completedAt: '2026-11-01T12:00:00Z' }),
    ])
    const status = flakeStatus(ledger, query)
    expect(status.greenRunsSince).toBe(0)
    expect(status.closable).toBe(false)
  })

  it('ignores a run whose job has no row in any attempt', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ job: 'lint', conclusion: 'success' }),
      row({ job: 'lint', conclusion: 'success', runAttempt: 2 }),
    ])
    expect(flakeStatus(ledger, query).lastFailure).toBeNull()
  })
})
