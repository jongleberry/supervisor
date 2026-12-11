import { afterEach, describe, expect, it } from 'vitest'
import { addRows, emptyLedger, type LedgerRow } from '../src/ci/ledger.js'
import { scanRepository } from '../src/ci/scan.js'
import { discoverRetries } from '../src/flake/discover.js'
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
      new Date('2027-02-01T00:00:00Z'),
    )
    expect(later.scan.truncated).toBe(false)
  })
})

describe('the gap outlives a run that completes after its boundary', () => {
  it('stays open until 30 days of re-runs plus the retention window have passed', async () => {
    const first = await scanned({ main: runs(1005, 5000, 'success', 60_000) })
    const small = { main: runs(20, 5000, 'success', 60_000) }
    // The boundary is about 2026-10-31T07:20Z. A retry requested up to 30 days later can run for
    // up to 35 more days, and its completion stays in retention for 14: the gap clears after 79
    // days, about 2027-01-18T07:20Z.
    const open = await again(first.dir, small, new Date('2026-11-20T00:00:00Z'))
    expect(open.scan.truncated).toBe(true)
    // About 50 days after the boundary: past 30 + 14, still before 79.
    const late = await again(first.dir, small, new Date('2026-12-20T00:00:00Z'))
    expect(late.scan.truncated).toBe(true)
    const justBefore = await again(first.dir, small, new Date('2027-01-18T00:00:00Z'))
    expect(justBefore.scan.truncated).toBe(true)
    const justAfter = await again(first.dir, small, new Date('2027-01-19T00:00:00Z'))
    expect(justAfter.scan.truncated).toBe(false)
  })
})

describe('a run retried between scans keeps its failed attempt', () => {
  it('still reports a pass on retry after the retry is omitted, then passes', async () => {
    const failed = { id: 10, at: '2026-11-01T00:00:00.000Z', job: 'failure' }
    const first = await scanned({ main: [failed] })
    expect(first.ledger.rows).toMatchObject([{ runId: 10, job: 'test', conclusion: 'failure' }])
    // The retry is still running, so the completed-only listing omits the run. It is not empty: an
    // older completed run, created inside the overlap, is listed, so a scan that dropped what the
    // listing lacks would drop the failed attempt here.
    const older = { id: 9, at: '2026-10-31T20:00:00.000Z', job: 'success' }
    const omitted = await again(first.dir, { main: [older] }, new Date('2026-11-02T12:00:00Z'))
    expect(omitted.scan.runsListed).toBe(1)
    expect(omitted.ledger.rows.map((item) => [item.runId, item.conclusion])).toEqual([
      [9, 'success'],
      [10, 'failure'],
    ])
    const passed = { ...failed, attempt: 2, job: 'success', earlier: [{ job: 'failure' }] }
    const done = await again(first.dir, { main: [passed] }, new Date('2026-11-02T13:00:00Z'))
    const status = flakeStatus(done.ledger, query)
    expect(status.passOnRetry).toMatchObject([{ runId: 10 }])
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

describe('flake status picks the newest failure and the highest retried attempt', () => {
  const sha = (letter: string) => letter.repeat(40)

  it('reports a newer failure over an older one that passed on retry later', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ runId: 1, headSha: sha('a'), completedAt: '2026-11-01T08:00:00Z' }),
      row({
        runId: 1,
        runAttempt: 2,
        conclusion: 'success',
        headSha: sha('a'),
        completedAt: '2026-11-01T12:00:00Z',
      }),
      row({ runId: 2, headSha: sha('b'), completedAt: '2026-11-01T10:00:00Z' }),
      row({
        runId: 3,
        conclusion: 'success',
        headSha: sha('b'),
        completedAt: '2026-11-01T11:00:00Z',
      }),
    ])
    const status = flakeStatus(ledger, query)
    expect(status.lastFailure).toMatchObject({ runId: 2, at: '2026-11-01T10:00:00Z' })
    expect(status.greenRunsSince).toBe(1)
    expect(status.passOnRetry.map((item) => item.runId)).toEqual([1])
  })

  it('reports the highest failed attempt before the pass, however the rows were inserted', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ runAttempt: 3, conclusion: 'success', completedAt: '2026-11-01T12:00:00Z' }),
      row({ runAttempt: 2, completedAt: '2026-11-01T10:00:00Z' }),
      row({ runAttempt: 1, completedAt: '2026-11-01T08:00:00Z' }),
    ])
    expect(flakeStatus(ledger, query).passOnRetry).toMatchObject([{ at: '2026-11-01T10:00:00Z' }])
    const found = discoverRetries(ledger, { repository: 'o/r', workflow: 'ci.yml', exclude: [] })
    expect(found.jobs[0]!.passOnRetry).toMatchObject([{ at: '2026-11-01T10:00:00Z' }])
  })
})
