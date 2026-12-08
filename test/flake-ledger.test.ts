import { afterEach, describe, expect, it } from 'vitest'
import { addRows } from '../src/ci/ledger.js'
import { MAX_PAGES, PER_PAGE } from '../src/ci/rest.js'
import { flakeStatus, type FlakeQuery } from '../src/flake/status.js'
import { cleanupScans, runs, scanned, type FakeHistory } from './helpers/flake.js'

afterEach(cleanupScans)

const query: FlakeQuery = {
  repository: 'o/r',
  workflow: 'ci.yml',
  job: 'test',
  threshold: 3,
  exclude: [],
}

const statusOf = async (history: FakeHistory, asked: FlakeQuery = query) =>
  flakeStatus((await scanned(history)).ledger, asked)

describe('flake status reads the ledger', () => {
  it('reads each run of a green history from the listing alone, without a job read', async () => {
    const { gh, ledger, scan } = await scanned({ main: runs(4, 10) })
    expect(flakeStatus(ledger, query).greenRunsSince).toBe(4)
    expect(scan).toMatchObject({ greenFromListing: 4, jobReads: 0, rowsAdded: 4 })
    expect(gh.calls.some((args) => args.join(' ').includes('/jobs'))).toBe(false)
  })

  it('reports a truncated window when the scan hit its page cap', async () => {
    const status = await statusOf({ main: runs(MAX_PAGES * PER_PAGE + 5, 5000, 'success', 60_000) })
    expect(status.truncated).toBe(true)
    expect(status.runsRead).toBe(MAX_PAGES * PER_PAGE)
  })

  it('is not truncated when the last page is short', async () => {
    expect((await statusOf({ main: runs(PER_PAGE + 1, 1000) })).truncated).toBe(false)
  })

  it('times a re-run by its latest attempt, so an old run failing again is the newest occurrence', async () => {
    const history = runs(5, 10)
    // Run 1 was created long ago, was re-run after the newer runs, and failed this time.
    history.unshift({ id: 1, at: '2026-11-15T00:00:00.000Z', attempt: 2, job: 'failure' })
    const status = await statusOf({ main: history })
    expect(status.lastFailure).toMatchObject({ runId: 1, kind: 'failure' })
    expect(status.greenRunsSince).toBe(0)
    expect(status.closable).toBe(false)
  })

  it('counts a cancelled run as neither a pass nor a failure but reads its jobs', async () => {
    const history = runs(4, 10)
    history[1] = { ...history[1]!, job: 'cancelled' }
    const { gh, ledger } = await scanned({ main: history })
    expect(flakeStatus(ledger, query)).toMatchObject({ greenRunsSince: 3, lastFailure: null })
    const reads = gh.calls.filter((args) => args.join(' ').includes('runs/9/attempts/1/jobs'))
    expect(reads).toHaveLength(1)
  })

  it('finds a failed job inside a cancelled run', async () => {
    const history = runs(3, 10)
    history[1] = {
      ...history[1]!,
      job: 'failure',
      jobs: { other: 'cancelled' },
      conclusion: 'cancelled',
    }
    const status = await statusOf({ main: history })
    expect(status.lastFailure).toMatchObject({ runId: 9, kind: 'failure' })
    expect(status.greenRunsSince).toBe(1)
  })

  it('matches a workflow by name when the scan has not mapped the file', async () => {
    const { ledger } = await scanned({ main: runs(2, 10) })
    ledger.scans = {}
    expect(flakeStatus(ledger, query).runsRead).toBe(2)
    expect(flakeStatus(ledger, { ...query, workflow: 'other.yml' }).runsRead).toBe(0)
  })

  it('ignores rows of a feature branch and of another workflow or repository', async () => {
    const { ledger } = await scanned({ main: runs(2, 10) })
    const base = ledger.rows[0]!
    addRows(ledger, [
      { ...base, runId: 900, branch: 'feature', job: 'test', conclusion: 'failure' },
      { ...base, runId: 901, workflow: 'Other', job: 'test', conclusion: 'failure' },
      { ...base, runId: 902, repository: 'o/other', job: 'test', conclusion: 'failure' },
    ])
    expect(flakeStatus(ledger, query)).toMatchObject({ runsRead: 2, lastFailure: null })
  })
})
