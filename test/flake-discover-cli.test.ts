import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { flakeIo, runs } from './helpers/flake.js'

const BASE = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--job', 'test']

describe('supervisor flake status discovery and config', () => {
  it('exits 1 when the config named by $SUPERVISOR_CONFIG does not exist', async () => {
    const t = flakeIo({ main: runs(3, 10) }, { SUPERVISOR_CONFIG: '/nonexistent/supervisor.json' })
    expect(await runCli(BASE, t.io)).toBe(1)
    expect(t.stderr()).toContain('supervisor flake status: supervisor config /nonexistent/')
    expect(t.stdout()).toBe('')
  })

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
    const t = flakeIo({ main })
    expect(await runCli(['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--json'], t.io)).toBe(0)
    const found = JSON.parse(t.stdout())
    expect(found.jobs.map((item: { job: string }) => item.job)).toEqual(['build', 'test'])
    expect(found.jobs[1].passOnRetry.map((item: { runId: number }) => item.runId)).toEqual([10, 8])
    expect(found).not.toHaveProperty('closable')
    expect(found).toMatchObject({ runsRead: 4, excluded: [] })
    const jobReads = t.gh.calls.filter((args) => args.join(' ').includes('/jobs?'))
    // Run 10: latest and 1 earlier; run 9: latest only (nothing passed); run 8: latest and 2 earlier. Attempt-1 runs: none.
    expect(jobReads).toHaveLength(2 + 1 + 3)
  })

  it('prints the discovery, leaves excluded runs out, and needs no config', async () => {
    const main = runs(3, 10)
    main[0] = {
      ...main[0]!,
      attempt: 2,
      jobs: { test: 'success' },
      earlier: [{ jobs: { test: 'failure' } }],
    }
    main[1] = {
      ...main[1]!,
      attempt: 2,
      jobs: { test: 'success' },
      earlier: [{ jobs: { test: 'failure' } }],
    }
    const t = flakeIo({ main })
    const argv = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--exclude-run', '10']
    expect(await runCli(argv, t.io)).toBe(0)
    expect(t.stdout()).toContain('ci.yml: 1 jobs passed on retry')
    expect(t.stdout()).toContain('job "test": 1 pass-on-retry\n  2026-')
    expect(t.stdout()).toContain('run 9')
    expect(t.stdout()).toContain('excluded runs: 10')
    expect(t.stdout()).not.toContain('closable')
    const none = flakeIo({ main: runs(2, 10) })
    await runCli(['flake', 'status', 'o/r', '--workflow', 'ci.yml'], none.io)
    expect(none.stdout()).toContain('0 jobs passed on retry')
  })
})
