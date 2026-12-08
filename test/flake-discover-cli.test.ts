import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { flakeIo, runs } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'

afterEach(cleanupLoops)

describe('supervisor flake status discovery', () => {
  it('lists only the jobs that passed on retry when --job is omitted', async () => {
    const main = runs(4, 10)
    main[0] = {
      ...main[0]!,
      attempt: 2,
      jobs: { lint: 'success', test: 'success', build: 'success' },
      earlier: [{ jobs: { lint: 'success', test: 'failure', build: 'failure' } }],
    }
    main[2] = {
      ...main[2]!,
      attempt: 3,
      jobs: { lint: 'success', test: 'success' },
      earlier: [{ jobs: { test: 'failure' } }, { jobs: { test: 'timed_out', lint: 'cancelled' } }],
    }
    main[1] = {
      ...main[1]!,
      attempt: 2,
      jobs: { lint: 'failure', unfinished: 'null' },
      earlier: [{ jobs: { lint: 'failure' } }],
    }
    const t = await flakeIo({ main })
    expect(await runCli(['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--json'], t.io)).toBe(0)
    const found = JSON.parse(t.stdout())
    expect(found.jobs.map((item: { job: string }) => item.job)).toEqual(['build', 'test'])
    expect(found.jobs[1].passOnRetry.map((item: { runId: number }) => item.runId)).toEqual([10, 8])
    expect(found).not.toHaveProperty('closable')
    expect(found).toMatchObject({ runsRead: 4, excluded: [] })
    const jobReads = t.gh.calls.filter((args) => args.join(' ').includes('/jobs?'))
    // Run 10: 2 attempts; run 9: 2 attempts; run 8: 3 attempts. The attempt-1 run is listed green.
    expect(jobReads).toHaveLength(2 + 2 + 3)
  })

  it('prints the discovery and leaves excluded runs out', async () => {
    const main = runs(3, 10)
    for (const index of [0, 1]) {
      main[index] = {
        ...main[index]!,
        attempt: 2,
        jobs: { test: 'success' },
        earlier: [{ jobs: { test: 'failure' } }],
      }
    }
    const t = await flakeIo({ main })
    const argv = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--exclude-run', '10']
    expect(await runCli(argv, t.io)).toBe(0)
    expect(t.stdout()).toContain('ci.yml: 1 jobs passed on retry')
    expect(t.stdout()).toContain('job "test": 1 pass-on-retry\n  2026-')
    expect(t.stdout()).toContain('run 9')
    expect(t.stdout()).toContain('excluded runs: 10')
    expect(t.stdout()).not.toContain('closable')
    const none = await flakeIo({ main: runs(2, 10) })
    await runCli(['flake', 'status', 'o/r', '--workflow', 'ci.yml'], none.io)
    expect(none.stdout()).toContain('0 jobs passed on retry')
  })
})
