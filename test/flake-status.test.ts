import { describe, expect, it } from 'vitest'
import { MAX_PAGES, MAX_RUNS, PER_PAGE } from '../src/flake/fetch.js'
import { flakeStatus, type FlakeQuery } from '../src/flake/status.js'
import { fakeGh, runs, type FakeRun } from './helpers/flake.js'

const query: FlakeQuery = {
  repository: 'o/r',
  workflow: 'ci.yml',
  job: 'test',
  threshold: 3,
  exclude: [],
}

/** Newest first: `greens` green runs, then one failed run, then older green runs. */
function afterFailure(greens: number): FakeRun[] {
  const history = runs(greens + 3, 100)
  history[greens]!.job = 'failure'
  return history
}

describe('flake status threshold', () => {
  it('is not closable with N-1 green runs since the last failure', async () => {
    const status = await flakeStatus(fakeGh({ main: afterFailure(2) }).run, query)
    expect(status.greenRunsSince).toBe(2)
    expect(status.closable).toBe(false)
    expect(status.lastFailure).toMatchObject({ runId: 98, kind: 'failure' })
    expect(status.lastFailure?.at).toBe('2026-10-31T22:00:00.000Z')
  })

  it('is closable at exactly N green runs, and counts timed_out as a failure', async () => {
    const history = afterFailure(3)
    history[3]!.job = 'timed_out'
    const status = await flakeStatus(fakeGh({ main: history }).run, query)
    expect(status).toMatchObject({ greenRunsSince: 3, closable: true, threshold: 3 })
    expect(status.lastFailure?.kind).toBe('failure')
  })

  it('merges default-branch and merge-queue runs by time and drops a run listed twice', async () => {
    const main = runs(2, 10)
    const queue = [{ ...runs(1, 50)[0]!, at: '2026-11-02T00:00:00.000Z' }, main[0]!]
    queue.push({ id: 60, at: '2026-10-01T00:00:00.000Z', job: 'failure' })
    const status = await flakeStatus(fakeGh({ main, queue }).run, query)
    expect(status.greenRunsSince).toBe(3)
    expect(status.lastFailure?.runId).toBe(60)
    expect(status.runsRead).toBe(4)
  })

  it('has no last failure and is closable when the runs read hold none', async () => {
    const status = await flakeStatus(fakeGh({ main: runs(4, 10) }).run, query)
    expect(status).toMatchObject({ lastFailure: null, greenRunsSince: 4, closable: true })
    expect(status.truncated).toBe(false)
  })

  it('is not closable with no runs at all', async () => {
    const status = await flakeStatus(fakeGh({ main: [] }).run, query)
    expect(status).toMatchObject({ lastFailure: null, greenRunsSince: 0, closable: false })
  })

  it('skips runs where the job did not run or ended neither green nor failed', async () => {
    const history = runs(5, 10)
    history[0]!.job = undefined
    history[1]!.job = 'cancelled'
    history[2]!.job = null
    const status = await flakeStatus(fakeGh({ main: history }).run, query)
    expect(status.greenRunsSince).toBe(2)
  })
})

describe('flake status pass-on-retry', () => {
  it('counts a pass after a failed earlier attempt of the same commit as an occurrence', async () => {
    const history = runs(5, 10)
    history[2] = { ...history[2]!, attempt: 2, earlier: [{ job: 'failure' }] }
    const status = await flakeStatus(fakeGh({ main: history }).run, query)
    expect(status.greenRunsSince).toBe(2)
    expect(status.lastFailure).toMatchObject({ runId: 8, kind: 'pass-on-retry' })
    expect(status.passOnRetry).toEqual([{ runId: 8, at: history[2]!.at, kind: 'pass-on-retry' }])
    expect(status.closable).toBe(false)
  })

  it('lists every pass-on-retry in the runs read, not only the last occurrence', async () => {
    const history = runs(6, 10)
    for (const index of [1, 4]) {
      history[index] = {
        ...history[index]!,
        attempt: 3,
        earlier: [{ job: 'success' }, { job: 'failure' }],
      }
    }
    const status = await flakeStatus(fakeGh({ main: history }).run, query)
    expect(status.passOnRetry.map((item) => item.runId)).toEqual([9, 6])
    expect(status.greenRunsSince).toBe(1)
  })

  it('does not count an earlier failure on another commit or a green earlier attempt', async () => {
    const history = runs(3, 10)
    history[0] = { ...history[0]!, attempt: 2, earlier: [{ job: 'failure', sha: 'b'.repeat(40) }] }
    history[1] = { ...history[1]!, attempt: 2, earlier: [{ job: 'success' }] }
    history[2] = { ...history[2]!, attempt: 2, earlier: [{ job: 'cancelled' }] }
    const status = await flakeStatus(fakeGh({ main: history }).run, query)
    expect(status).toMatchObject({ greenRunsSince: 3, passOnRetry: [], lastFailure: null })
  })

  it('counts a run whose latest attempt failed as a failure, not a pass-on-retry', async () => {
    const history = runs(2, 10, 'failure')
    history[1] = { ...history[1]!, job: 'success' }
    history[0] = { ...history[0]!, attempt: 2, earlier: [{ job: 'failure' }] }
    const status = await flakeStatus(fakeGh({ main: history }).run, query)
    expect(status.lastFailure?.kind).toBe('failure')
    expect(status.passOnRetry).toEqual([])
  })
})

describe('flake status excluded runs', () => {
  it('leaves an excluded failed run out of the counts', async () => {
    const history = afterFailure(2)
    const gh = fakeGh({ main: history })
    const status = await flakeStatus(gh.run, { ...query, exclude: [98] })
    expect(status).toMatchObject({ greenRunsSince: 4, closable: true, lastFailure: null })
    expect(status.excluded).toEqual([98])
    expect(status.runsRead).toBe(4)
    expect(gh.calls.some((args) => args.join(' ').includes('runs/98/'))).toBe(false)
  })

  it('leaves an excluded green run out, and ignores an id that was not read', async () => {
    const status = await flakeStatus(fakeGh({ main: runs(4, 10) }).run, {
      ...query,
      exclude: [10, 999],
    })
    expect(status.greenRunsSince).toBe(3)
    expect(status.excluded).toEqual([10])
  })
})

describe('flake status run cap', () => {
  const total = MAX_PAGES * PER_PAGE * 2
  const history = { main: runs(total, 1000), queue: runs(total, 5000) }

  it('reads at most MAX_PAGES pages per source and MAX_RUNS runs', async () => {
    const gh = fakeGh(history)
    const status = await flakeStatus(gh.run, { ...query, threshold: 20 })
    const listings = gh.calls.filter((args) => args.join(' ').includes('/runs?'))
    expect(listings).toHaveLength(MAX_PAGES * 2)
    expect(status.runsRead).toBe(MAX_RUNS)
    expect(status.truncated).toBe(true)
    expect(status.greenRunsSince).toBe(MAX_RUNS)
  })

  it('stops paginating at a short page and is not truncated', async () => {
    const gh = fakeGh({ main: runs(PER_PAGE + 1, 1000) })
    const status = await flakeStatus(gh.run, query)
    const listings = gh.calls.filter((args) => args.join(' ').includes('/runs?'))
    expect(listings).toHaveLength(2 + 1)
    expect(status.truncated).toBe(false)
  })
})

describe('flake status reads as real gh prints', () => {
  it('reads the default branch as plain text and lists its runs', async () => {
    const gh = fakeGh({ main: runs(3, 10) })
    await flakeStatus(gh.run, query)
    expect(gh.calls[0]).toEqual(['api', 'repos/o/r', '--jq', '.default_branch'])
    expect(gh.calls[1]!.join(' ')).toContain('branch=main&')
  })

  it('fails clearly when GitHub names no default branch', async () => {
    await expect(flakeStatus(fakeGh({ main: [], branch: '' }).run, query)).rejects.toThrow(
      'GitHub returned no default branch',
    )
  })

  it('fails clearly when the default branch read fails', async () => {
    await expect(flakeStatus(fakeGh({ main: [], failOn: 'repos/o/r' }).run, query)).rejects.toThrow(
      'gh api repos/o/r exited 1: HTTP 502',
    )
  })

  it('finds a job that is on a later page of the jobs listing', async () => {
    const gh = fakeGh({ main: runs(4, 10), jobsOnLaterPage: true })
    const status = await flakeStatus(gh.run, query)
    expect(status.greenRunsSince).toBe(4)
    const jobCalls = gh.calls.filter((args) => args.join(' ').includes('/jobs?'))
    expect(jobCalls.every((args) => args.includes('--paginate'))).toBe(true)
  })

  it('times a re-run by its latest attempt, so an old run failing again is the newest occurrence', async () => {
    const history = runs(5, 10)
    // Run 1 was created long ago, was re-run after the newer runs, and failed this time.
    history.unshift({ id: 1, at: '2026-11-15T00:00:00.000Z', attempt: 2, job: 'failure' })
    const gh = fakeGh({ main: history })
    const status = await flakeStatus(gh.run, query)
    expect(status.lastFailure).toMatchObject({ runId: 1, kind: 'failure' })
    expect(status.greenRunsSince).toBe(0)
    expect(status.closable).toBe(false)
    expect(gh.calls[1]!.join(' ')).toContain('run_started_at')
  })
})
