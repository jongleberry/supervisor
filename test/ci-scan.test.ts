import { afterEach, describe, expect, it } from 'vitest'
import { addRows, ALL_JOBS, readLedger, updateLedger, type LedgerRow } from '../src/ci/ledger.js'
import { MAX_JOB_READS, scanRepository } from '../src/ci/scan.js'
import { cleanupScans, fakeGh, runs, scanned, SHA, type FakeHistory } from './helpers/flake.js'

afterEach(cleanupScans)

const NOW = new Date('2026-11-02T00:00:00Z')

function seeded(fields: Partial<LedgerRow>): LedgerRow {
  return {
    repository: 'o/r',
    workflow: 'CI',
    job: 'test',
    runId: 10,
    runAttempt: 1,
    headSha: SHA,
    branch: 'main',
    conclusion: 'failure',
    completedAt: '2026-11-01T00:00:00Z',
    ...fields,
  }
}

async function again(dir: string, history: FakeHistory, floor = 1000) {
  const gh = fakeGh(history)
  const scan = await scanRepository({
    dir,
    repository: 'o/r',
    run: gh.run,
    now: NOW,
    retentionDays: 14,
    floor,
  })
  return { gh, scan, ledger: await readLedger(dir) }
}

const jobCalls = (calls: string[][]) => calls.filter((args) => args.join(' ').includes('/jobs'))

describe('supervisor ci scan', () => {
  it('holds below the floor after reading only the free rate limit', async () => {
    const { gh, scan, ledger } = await scanned({ main: runs(3, 10), remaining: 999 })
    expect(scan).toMatchObject({ held: true, remaining: 999, floor: 1000, rowsAdded: 0 })
    expect(gh.calls).toEqual([['api', 'rate_limit', '--jq', '.resources.core.remaining']])
    expect(ledger.rows).toEqual([])
    expect(ledger.scans).toEqual({})
  })

  it('runs at exactly the floor, and rejects a rate limit that is not a count', async () => {
    expect((await scanned({ main: [], remaining: 1000 })).scan.held).toBe(false)
    const gh = fakeGh({ main: [] })
    gh.run.mockResolvedValueOnce({ code: 0, stdout: 'n/a\n', stderr: '' })
    await expect(
      scanRepository({
        dir: 'x',
        repository: 'o/r',
        run: gh.run,
        now: NOW,
        retentionDays: 14,
        floor: 0,
      }),
    ).rejects.toThrow('gh api rate_limit printed no count')
  })

  it('records a first-attempt success run as all green from the listing, with no job read', async () => {
    const { gh, scan, ledger } = await scanned({ main: runs(3, 10), queue: runs(1, 50) })
    expect(scan).toMatchObject({ runsListed: 4, greenFromListing: 4, jobReads: 0, held: false })
    expect(jobCalls(gh.calls)).toEqual([])
    expect(ledger.rows.every((row) => row.job === ALL_JOBS && row.conclusion === 'success')).toBe(
      true,
    )
    expect(ledger.scans['o/r']).toMatchObject({
      branch: 'main',
      truncated: false,
      workflows: { 'ci.yml': 'CI' },
    })
    expect(ledger.rows.find((row) => row.runId === 50)?.branch).toBe(
      'gh-readonly-queue/main/pr-1-abc',
    )
  })

  it('reads the jobs of a failed run once, and never again', async () => {
    const history = runs(2, 10)
    history[0]!.job = 'failure'
    history[0]!.jobs = { lint: 'success' }
    const first = await scanned({ main: history })
    expect(first.scan).toMatchObject({ jobReads: 1, greenFromListing: 1 })
    expect(
      first.ledger.rows
        .filter((row) => row.runId === 10)
        .map((row) => row.job)
        .sort(),
    ).toEqual(['lint', 'test'])
    const second = await again(first.dir, { main: history })
    expect(second.scan).toMatchObject({ jobReads: 0, rowsAdded: 0, greenFromListing: 0 })
    expect(jobCalls(second.gh.calls)).toEqual([])
  })

  it('reads the jobs of a cancelled run, since one job can still have failed', async () => {
    const history = runs(1, 10)
    history[0] = { ...history[0]!, job: 'failure', conclusion: 'cancelled' }
    const { ledger } = await scanned({ main: history })
    expect(ledger.rows).toMatchObject([{ job: 'test', conclusion: 'failure', runId: 10 }])
  })

  it('skips an attempt the relay already wrote, even when the listing says failure', async () => {
    const dir = (await scanned({ main: [] })).dir
    await updateLedger(dir, NOW, 14, (ledger) => addRows(ledger, [seeded({})]))
    const history = runs(2, 10)
    history[0]!.job = 'failure'
    const { gh, ledger, scan } = await again(dir, { main: history })
    expect(scan).toMatchObject({ jobReads: 0, greenFromListing: 1 })
    expect(jobCalls(gh.calls)).toEqual([])
    expect(ledger.rows.filter((row) => row.runId === 10)).toHaveLength(1)
  })

  it('names the jobs of a re-run success, reading only the attempts the ledger lacks', async () => {
    const dir = (await scanned({ main: [] })).dir
    await updateLedger(dir, NOW, 14, (ledger) => addRows(ledger, [seeded({ runAttempt: 1 })]))
    const history = runs(1, 10)
    history[0] = { ...history[0]!, attempt: 3, earlier: [{ job: 'failure' }, { job: 'failure' }] }
    const { gh, ledger } = await again(dir, { main: history })
    expect(jobCalls(gh.calls).map((args) => /attempts\/(\d)/.exec(args.join(' '))![1])).toEqual([
      '2',
      '3',
    ])
    const mine = ledger.rows.filter((row) => row.runId === 10)
    expect(mine.map((row) => row.runAttempt).sort()).toEqual([1, 2, 3])
    expect(mine.map((row) => row.job)).not.toContain(ALL_JOBS)
  })

  it('resumes from its cursor, minus an overlap for runs that were still going', async () => {
    const first = await scanned({ main: runs(3, 10) })
    const { gh, scan } = await again(first.dir, { main: runs(3, 10) })
    const listing = decodeURIComponent(
      gh.calls.find((args) => args.join(' ').includes('/runs?'))!.join(' '),
    )
    // The newest run of runs(3, 10) was created 2026-11-01T00:00:00Z; the overlap is 6 hours.
    expect(listing).toContain('created=>=2026-10-31T18:00:00Z')
    expect(scan.greenFromListing).toBe(0)
    const fresh = decodeURIComponent(
      first.gh.calls.find((args) => args.join(' ').includes('/runs?'))!.join(' '),
    )
    expect(fresh).toContain('created=>=2026-10-19T00:00:00Z')
  })

  it('stops at the job-read budget, keeps the cursor behind the unread run and carries on next time', async () => {
    const failing = (id: number, hours: number): FakeHistory['main'][number] => ({
      id,
      at: new Date(Date.UTC(2026, 10, 1) - hours * 3_600_000).toISOString(),
      job: 'failure',
    })
    const history = {
      main: Array.from({ length: MAX_JOB_READS + 2 }, (_, i) => failing(1000 - i, i)),
    }
    const first = await scanned(history)
    expect(first.scan).toMatchObject({ jobReads: MAX_JOB_READS, deferred: true })
    expect(first.ledger.rows).toHaveLength(MAX_JOB_READS)
    const second = await again(first.dir, history)
    expect(second.scan).toMatchObject({ jobReads: 2, deferred: false })
    expect(second.ledger.rows).toHaveLength(MAX_JOB_READS + 2)
  })

  it('limits job reads by the quota left above the floor', async () => {
    const history = runs(4, 10, 'failure')
    const { scan } = await scanned({ main: history, remaining: 1002 })
    expect(scan).toMatchObject({ jobReads: 2, deferred: true })
  })

  it('fails clearly when a listing or a jobs read fails', async () => {
    await expect(scanned({ main: runs(1, 10), failOn: '/runs?' })).rejects.toThrow(
      /exited 1: HTTP 502/,
    )
    const history = runs(1, 10, 'failure')
    await expect(scanned({ main: history, failOn: '/jobs?' })).rejects.toThrow(/exited 1: HTTP 502/)
  })
})
