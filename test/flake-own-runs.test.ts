import { afterEach, describe, expect, it } from 'vitest'
import { discoverRetries } from '../src/flake/discover.js'
import { flakeStatus, type FlakeQuery } from '../src/flake/status.js'
import { cleanupScans, runs, scanned, type FakeRun } from './helpers/flake.js'

afterEach(cleanupScans)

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

describe('flake status ignores runs that are not the repository own', () => {
  const fork = { event: 'pull_request', repo: 'someone/r' }

  it('ignores a fork pull_request run on a branch named main, green or failing', async () => {
    const history = afterFailure(3)
    history.unshift(
      { id: 500, at: '2026-11-20T00:00:00.000Z', job: 'failure', ...fork },
      { id: 501, at: '2026-11-21T00:00:00.000Z', job: 'success', ...fork },
    )
    const { gh, ledger } = await scanned({ main: history })
    const status = flakeStatus(ledger, query)
    expect(status).toMatchObject({ greenRunsSince: 3, closable: true })
    expect(status.lastFailure?.runId).toBe(97)
    expect(status.runsRead).toBe(history.length - 2)
    expect(gh.calls.some((args) => args.join(' ').includes('runs/50'))).toBe(false)
  })

  it('ignores a same-repository pull_request run and a push run from another repository', async () => {
    const history = runs(4, 10)
    history.unshift(
      { id: 500, at: '2026-11-20T00:00:00.000Z', job: 'failure', event: 'pull_request' },
      { id: 501, at: '2026-11-21T00:00:00.000Z', job: 'failure', repo: 'someone/r' },
    )
    const status = flakeStatus((await scanned({ main: history })).ledger, query)
    expect(status).toMatchObject({ greenRunsSince: 4, lastFailure: null, lastFailureAt: null })
  })

  it('matches the repository name regardless of case and exposes lastFailureAt', async () => {
    const history = afterFailure(1)
    history[0] = { ...history[0]!, repo: 'O/R' }
    const status = flakeStatus((await scanned({ main: history })).ledger, query)
    expect(status.greenRunsSince).toBe(1)
    expect(status.lastFailureAt).toBe(status.lastFailure?.at)
    expect(status.lastFailureAt).toBe('2026-10-31T23:00:00.000Z')
  })
})

describe('flake discovery ignores runs that are not the repository own', () => {
  it('ignores a fork pull_request run on a branch named main that passed on retry', async () => {
    const retry = {
      attempt: 2,
      jobs: { test: 'success' },
      earlier: [{ jobs: { test: 'failure' } }],
    }
    const history = runs(2, 10)
    history.unshift({
      id: 500,
      at: '2026-11-20T00:00:00.000Z',
      event: 'pull_request',
      repo: 'x/r',
      ...retry,
    })
    history.unshift({ id: 501, at: '2026-11-21T00:00:00.000Z', ...retry })
    const { ledger } = await scanned({ main: history })
    const found = discoverRetries(ledger, { repository: 'o/r', workflow: 'ci.yml', exclude: [] })
    expect(found.jobs).toEqual([
      {
        job: 'test',
        passOnRetry: [
          {
            runId: 501,
            at: '2026-11-21T00:00:00.000Z',
            kind: 'pass-on-retry',
            headSha: 'a'.repeat(40),
          },
        ],
      },
    ])
    expect(found.runsRead).toBe(3)
  })
})
