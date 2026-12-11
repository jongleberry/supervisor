import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { flakeIo, type FakeRun } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'
import { ARGV, CLEARED, CLOSED, report, withIssues, type FakeIssue } from './helpers/miss-rate.js'

afterEach(cleanupLoops)

describe('supervisor ci miss-rate', () => {
  it('counts a failure that has cleared and the verdict of an issue that has closed', async () => {
    const { code, out, wrapped } = await report(CLEARED, [CLOSED])
    expect(code).toBe(0)
    expect(out.covered).toBe(true)
    expect(out.gaps).toEqual([])
    expect(out.failures).toMatchObject([
      { runId: 11, job: 'test', completedAt: '2026-10-28T10:00:00Z' },
    ])
    expect(out.verdicts).toEqual({
      missed: 1,
      notMissed: 0,
      unknown: 0,
      issues: [{ number: 7, verdict: 'missed' }],
    })
    // The reads are bounded by the period, and the search names no state so closed issues are found.
    expect(wrapped.searches).toEqual([
      'search/issues?q=repo:o/r is:issue "Failing test file:" in:body updated:>=2026-10-26&per_page=100&page=1',
    ])
    expect(wrapped.reads).toEqual([
      'repos/o/r/issues/7/comments?since=2026-10-26T00:00:00Z&per_page=100',
    ])
  })

  it('keeps the newest verdict per issue and counts each kind once, from comments and the body', async () => {
    const issues: FakeIssue[] = [
      {
        number: 1,
        created: '2026-10-27T00:00:00Z',
        body: 'Test-plan verdict: unknown',
        comments: [
          { created: '2026-10-27T05:00:00Z', body: '  test-plan verdict: Not Missed because x' },
          { created: '2026-10-27T06:00:00Z', body: 'no verdict here' },
        ],
      },
      { number: 2, created: '2026-10-27T00:00:00Z', body: 'Test-plan verdict: unknown' },
      // Written before the period and after it: neither counts.
      {
        number: 3,
        created: '2026-10-01T00:00:00Z',
        body: 'Test-plan verdict: missed',
        comments: [
          { created: '2026-10-25T23:59:59Z', body: 'Test-plan verdict: missed' },
          { created: '2026-11-02T00:00:00Z', body: 'Test-plan verdict: missed' },
        ],
      },
      { number: 4, created: '2026-10-27T00:00:00Z', body: undefined },
    ]
    const { out } = await report([], issues)
    expect(out.verdicts).toEqual({
      missed: 0,
      notMissed: 1,
      unknown: 1,
      issues: [
        { number: 1, verdict: 'not missed' },
        { number: 2, verdict: 'unknown' },
      ],
    })
  })

  it('counts the failures of the whole period and nothing outside it', async () => {
    const runs: FakeRun[] = [
      { id: 5, at: '2026-11-01T23:59:59Z', job: 'timed_out' },
      { id: 4, at: '2026-11-02T00:00:00Z', job: 'failure' },
      {
        id: 3,
        at: '2026-10-26T00:00:00Z',
        job: 'failure',
        attempt: 2,
        earlier: [{ job: 'failure' }],
      },
      { id: 2, at: '2026-10-25T23:59:59Z', job: 'failure' },
    ]
    const { out } = await report(runs, [])
    expect(out.failures.map((item: { runId: number }) => item.runId)).toEqual([3, 3, 5])
    expect(out.covered).toBe(true)
  })

  it('prints a plain summary', async () => {
    const t = await flakeIo({ main: CLEARED })
    const argv = ARGV.slice(0, -1)
    expect(await runCli(argv, withIssues(t.io, [CLOSED]).io)).toBe(0)
    expect(t.stdout()).toContain('o/r 2026-10-26..2026-11-01 (UTC days): covered\n')
    expect(t.stdout()).toContain('failed jobs: 1\n  2026-10-28T10:00:00Z run 11 #1 CI / test\n')
    expect(t.stdout()).toContain('verdicts: 1 missed, 0 not missed, 0 unknown\n  #7 missed\n')
  })
})
