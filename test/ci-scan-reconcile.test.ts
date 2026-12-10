import { afterEach, describe, expect, it } from 'vitest'
import { addRows, ALL_JOBS, updateLedger, type LedgerRow } from '../src/ci/ledger.js'
import { scanRepository } from '../src/ci/scan.js'
import { cleanupScans, fakeGh, runs, scanned, SHA } from './helpers/flake.js'

afterEach(cleanupScans)

const NOW = new Date('2026-11-02T00:00:00Z')

function relayed(fields: Partial<LedgerRow>): LedgerRow {
  return {
    repository: 'o/r',
    workflow: 'CI',
    job: 'test',
    runId: 5,
    runAttempt: 1,
    headSha: SHA,
    branch: 'main',
    conclusion: 'failure',
    completedAt: '2026-10-31T00:00:00Z',
    ...fields,
  }
}

async function scanWith(rows: LedgerRow[], history = { main: runs(3, 10) }) {
  const dir = (await scanned({ main: [] })).dir
  await updateLedger(dir, NOW, 14, (ledger) => addRows(ledger, rows))
  return await scanRepository({
    dir,
    repository: 'o/r',
    run: fakeGh(history).run,
    now: NOW,
    retentionDays: 14,
    floor: 0,
  })
}

describe('scan reconciles relayed rows against the run listing', () => {
  it('drops the rows of a run the listing leaves out, inside the listed window', async () => {
    const forks = runs(1, 30).map((item) => ({ ...item, event: 'pull_request' }))
    const { scan, ledger } = await scanWith(
      [relayed({ runId: 9 }), relayed({ runId: 20 }), relayed({ runId: 20, job: 'lint' })],
      { main: [...runs(3, 10), ...forks] },
    )
    expect(scan.rowsDropped).toBe(2)
    expect(ledger.rows.some((row) => row.runId === 20)).toBe(false)
    expect(ledger.rows.some((row) => row.runId === 9 && row.job === 'test')).toBe(true)
  })

  it('keeps older runs, recent rows, other repositories and listed runs', async () => {
    const { scan, ledger } = await scanWith([
      relayed({ runId: 3 }),
      relayed({ runId: 20, completedAt: '2026-11-01T23:00:00Z' }),
      relayed({ runId: 20, repository: 'o/other' }),
      relayed({ runId: 10, job: ALL_JOBS }),
    ])
    expect(scan.rowsDropped).toBe(0)
    expect(ledger.rows.map((row) => row.runId).sort((a, b) => a - b)).toEqual([3, 8, 9, 10, 20, 20])
  })

  it('drops nothing when the listing is empty', async () => {
    const { scan, ledger } = await scanWith([relayed({ runId: 20 })], { main: [] })
    expect(scan.rowsDropped).toBe(0)
    expect(ledger.rows).toHaveLength(1)
  })
})
