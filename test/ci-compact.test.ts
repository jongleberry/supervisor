import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ALL_JOBS, compactGreen } from '../src/ci/compact.js'
import { addRows, emptyLedger, readLedger, updateLedger, type LedgerRow } from '../src/ci/ledger.js'
import { flakeStatus } from '../src/flake/status.js'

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
    completedAt: '2026-11-19T10:00:00Z',
    ...fields,
  }
}

const query = {
  repository: 'acme/widgets',
  workflow: 'CI',
  job: 'test',
  threshold: 1,
  exclude: [],
}

it('folds successful jobs into the all-jobs row and dates it by the earliest of them', () => {
  const ledger = emptyLedger()
  const failedJob = row({ job: 'optional', conclusion: 'failure' })
  const kept = [
    row({ runAttempt: 2 }),
    row({ runId: 2 }),
    row({ repository: 'acme/other' }),
    failedJob,
  ]
  ledger.rows = [
    row(),
    row({ job: 'lint', completedAt: '2026-11-19T09:00:00Z' }),
    row({ job: ALL_JOBS, completedAt: '2026-11-19T11:00:00Z' }),
    ...kept,
  ]
  compactGreen(ledger)
  expect(ledger.rows).toEqual([
    row({ job: ALL_JOBS, completedAt: '2026-11-19T09:00:00Z' }),
    ...kept,
  ])
})

it('folds on every ledger write, also job rows the relay delivers after the scan', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ci-compact-'))
  try {
    const now = new Date('2026-11-20T00:00:00Z')
    for (const added of [row({ job: ALL_JOBS }), row(), row({ job: 'lint' })]) {
      await updateLedger(dir, now, 14, (ledger) => addRows(ledger, [added]))
    }
    expect((await readLedger(dir)).rows).toEqual([row({ job: ALL_JOBS })])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('does not count a job that passed before the last failure, though its run ended after', () => {
  const ledger = emptyLedger()
  ledger.rows = [
    row({ runId: 2, conclusion: 'failure', completedAt: '2026-11-19T10:30:00Z' }),
    row(),
    row({ job: ALL_JOBS, completedAt: '2026-11-19T11:00:00Z' }),
  ]
  const before = flakeStatus(ledger, query)
  compactGreen(ledger)
  expect(flakeStatus(ledger, query)).toEqual(before)
  expect(before).toMatchObject({ greenRunsSince: 0, closable: false })
})

it('carries a folded pass over to a re-run that left the job out', () => {
  const ledger = emptyLedger()
  ledger.rows = [
    row(),
    row({ job: ALL_JOBS, completedAt: '2026-11-19T11:00:00Z' }),
    row({ job: 'lint', runAttempt: 2, completedAt: '2026-11-19T12:00:00Z' }),
  ]
  const before = flakeStatus(ledger, query)
  compactGreen(ledger)
  expect(flakeStatus(ledger, query)).toEqual(before)
  expect(before.greenRunsSince).toBe(1)
})
