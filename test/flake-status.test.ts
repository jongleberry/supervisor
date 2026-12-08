import { afterEach, describe, expect, it } from 'vitest'
import { flakeStatus, type FlakeQuery } from '../src/flake/status.js'
import { cleanupScans, runs, scanned, type FakeHistory, type FakeRun } from './helpers/flake.js'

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

/** Newest first: `greens` green runs, then one failed run, then older green runs. */
function afterFailure(greens: number): FakeRun[] {
  const history = runs(greens + 3, 100)
  history[greens]!.job = 'failure'
  return history
}

describe('flake status threshold', () => {
  it('is not closable with N-1 green runs since the last failure', async () => {
    const status = await statusOf({ main: afterFailure(2) })
    expect(status.greenRunsSince).toBe(2)
    expect(status.closable).toBe(false)
    expect(status.lastFailure).toMatchObject({ runId: 98, kind: 'failure' })
    expect(status.lastFailure?.at).toBe('2026-10-31T22:00:00.000Z')
  })

  it('is closable at exactly N green runs, and counts timed_out as a failure', async () => {
    const history = afterFailure(3)
    history[3]!.job = 'timed_out'
    const status = await statusOf({ main: history })
    expect(status).toMatchObject({ greenRunsSince: 3, closable: true, threshold: 3 })
    expect(status.lastFailure?.kind).toBe('failure')
  })

  it('merges default-branch and merge-queue runs by time and drops a run listed twice', async () => {
    const main = runs(2, 10)
    const queue = [{ ...runs(1, 50)[0]!, at: '2026-11-02T00:00:00.000Z' }, main[0]!]
    queue.push({ id: 60, at: '2026-10-25T00:00:00.000Z', job: 'failure' })
    const status = await statusOf({ main, queue })
    expect(status.greenRunsSince).toBe(3)
    expect(status.lastFailure?.runId).toBe(60)
    expect(status.runsRead).toBe(4)
  })

  it('has no last failure and is closable when the runs read hold none', async () => {
    const status = await statusOf({ main: runs(4, 10) })
    expect(status).toMatchObject({ lastFailure: null, greenRunsSince: 4, closable: true })
    expect(status.truncated).toBe(false)
  })

  it('is not closable with no runs at all', async () => {
    const status = await statusOf({ main: [] })
    expect(status).toMatchObject({ lastFailure: null, greenRunsSince: 0, closable: false })
  })

  it('skips runs where the job ended neither green nor failed, or has no finished job', async () => {
    const history = runs(5, 10)
    history[1]!.job = 'cancelled'
    history[2]!.job = null
    history[2]!.conclusion = 'cancelled'
    const status = await statusOf({ main: history })
    expect(status.greenRunsSince).toBe(3)
  })

  it('counts a job a successful run did not run as green, since the listing says every job passed', async () => {
    const history = runs(2, 10)
    history[0]!.job = undefined
    expect((await statusOf({ main: history })).greenRunsSince).toBe(2)
  })

  it('skips a non-successful run in which the job did not run', async () => {
    const history = runs(2, 10)
    history[0] = {
      ...history[0]!,
      job: undefined,
      conclusion: 'cancelled',
      jobs: { other: 'cancelled' },
    }
    expect((await statusOf({ main: history })).greenRunsSince).toBe(1)
  })
})

describe('flake status pass-on-retry', () => {
  it('counts a pass after a failed earlier attempt of the same commit as an occurrence', async () => {
    const history = runs(5, 10)
    history[2] = { ...history[2]!, attempt: 2, earlier: [{ job: 'failure' }] }
    const status = await statusOf({ main: history })
    expect(status.greenRunsSince).toBe(2)
    expect(status.lastFailure).toMatchObject({ runId: 8, kind: 'pass-on-retry' })
    expect(status.passOnRetry).toEqual([
      { runId: 8, at: history[2]!.at, kind: 'pass-on-retry', headSha: 'a'.repeat(40) },
    ])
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
    const status = await statusOf({ main: history })
    expect(status.passOnRetry.map((item) => item.runId)).toEqual([9, 6])
    expect(status.greenRunsSince).toBe(1)
  })

  it('does not count an earlier failure on another commit or a green earlier attempt', async () => {
    const history = runs(3, 10)
    history[0] = { ...history[0]!, attempt: 2, earlier: [{ job: 'failure', sha: 'b'.repeat(40) }] }
    history[1] = { ...history[1]!, attempt: 2, earlier: [{ job: 'success' }] }
    history[2] = { ...history[2]!, attempt: 2, earlier: [{ job: 'cancelled' }] }
    const status = await statusOf({ main: history })
    expect(status).toMatchObject({ greenRunsSince: 3, passOnRetry: [], lastFailure: null })
  })

  it('counts a run whose latest attempt failed as a failure, not a pass-on-retry', async () => {
    const history = runs(2, 10, 'failure')
    history[1] = { ...history[1]!, job: 'success' }
    history[0] = { ...history[0]!, attempt: 2, earlier: [{ job: 'failure' }] }
    const status = await statusOf({ main: history })
    expect(status.lastFailure?.kind).toBe('failure')
    expect(status.passOnRetry).toEqual([])
  })
})

describe('flake status excluded runs', () => {
  it('leaves an excluded failed run out of the counts', async () => {
    const status = await statusOf({ main: afterFailure(2) }, { ...query, exclude: [98] })
    expect(status).toMatchObject({ greenRunsSince: 4, closable: true, lastFailure: null })
    expect(status.excluded).toEqual([98])
    expect(status.runsRead).toBe(4)
  })

  it('leaves an excluded green run out, and ignores an id that was not read', async () => {
    const status = await statusOf({ main: runs(4, 10) }, { ...query, exclude: [10, 999] })
    expect(status.greenRunsSince).toBe(3)
    expect(status.excluded).toEqual([10])
  })
})
