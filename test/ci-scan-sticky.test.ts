import { afterEach, describe, expect, it } from 'vitest'
import { addRows, emptyLedger, type LedgerRow } from '../src/ci/ledger.js'
import { scanRepository } from '../src/ci/scan.js'
import { flakeStatus } from '../src/flake/status.js'
import { cleanupScans, fakeGh, runs, scanned } from './helpers/flake.js'

afterEach(cleanupScans)

const NOW = new Date('2026-11-02T00:00:00Z')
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
    completedAt: '2026-11-01T09:00:00Z',
    ...fields,
  }
}

async function again(dir: string, history: Parameters<typeof fakeGh>[0], now: Date) {
  return await scanRepository({
    dir,
    repository: 'o/r',
    run: fakeGh(history).run,
    now,
    retentionDays: 14,
    floor: 0,
  })
}

describe('a capped scan stays incomplete until the gap ages out', () => {
  it('keeps truncated true when a later scan fits in one page, then clears it past retention', async () => {
    const first = await scanned({ main: runs(1005, 5000, 'success', 60_000) })
    expect(first.scan.truncated).toBe(true)
    const second = await again(first.dir, { main: runs(20, 5000, 'success', 60_000) }, NOW)
    expect(second.scan.truncated).toBe(true)
    expect(second.ledger.scans['o/r']!.truncated).toBe(true)
    const later = await again(
      first.dir,
      { main: runs(20, 5000, 'success', 60_000) },
      new Date('2026-12-30T00:00:00Z'),
    )
    expect(later.scan.truncated).toBe(false)
  })
})

describe('a capped listing with no usable runs', () => {
  it('still counts as incomplete', async () => {
    const forks = runs(1000, 5000, 'success', 60_000).map((item) => ({
      ...item,
      event: 'pull_request',
    }))
    const { scan } = await scanned({ main: forks })
    expect(scan).toMatchObject({ runsListed: 0, truncated: true })
  })
})

describe('flake status occurrence time and commit', () => {
  it("dates a failure by the job's own completion, not a sibling job's", () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({}),
      row({ job: 'lint', conclusion: 'success', completedAt: '2026-11-01T11:00:00Z' }),
    ])
    const status = flakeStatus(ledger, query)
    expect(status.lastFailureAt).toBe('2026-11-01T09:00:00Z')
    expect(status.lastFailure?.headSha).toBe('a'.repeat(40))
  })
})
