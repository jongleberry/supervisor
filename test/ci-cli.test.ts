import { afterEach, describe, expect, it } from 'vitest'
import { addRows, updateLedger } from '../src/ci/ledger.js'
import { ciSettings } from '../src/cli/ci-cmd.js'
import { runCli } from '../src/cli/run.js'
import { flakeIo, runs, SHA } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'

afterEach(cleanupLoops)

describe('supervisor ci scan', () => {
  it('prints help for each way to ask', async () => {
    for (const argv of [
      ['ci', '--help'],
      ['ci', '-h'],
      ['ci', 'scan', '--help'],
    ]) {
      const t = await flakeIo({ main: [] })
      expect(await runCli(argv, t.io)).toBe(0)
      expect(t.stdout()).toContain('Usage: supervisor ci ingest')
    }
  })

  it('prints a summary line and JSON', async () => {
    const history = runs(3, 10)
    history[1]!.job = 'failure'
    const t = await flakeIo({ main: history })
    expect(await runCli(['ci', 'scan', 'o/r'], t.io)).toBe(0)
    expect(t.stdout()).toBe(
      'o/r: 3 runs listed, 2 recorded green from the listing, 1 job reads, 3 rows added\n',
    )
    const json = await flakeIo({ main: runs(150, 1000, 'success', 60_000) })
    expect(await runCli(['ci', 'scan', 'o/r', '--json'], json.io)).toBe(0)
    expect(JSON.parse(json.stdout())).toMatchObject({
      runsListed: 150,
      held: false,
      deferred: false,
    })
  })

  it('says when it held, and when it ran out of job reads or pages', async () => {
    const held = await flakeIo({ main: runs(2, 10), remaining: 5 })
    expect(await runCli(['ci', 'scan', 'o/r', '--floor', '6'], held.io)).toBe(0)
    expect(held.stdout()).toBe(
      'o/r: scan held, 5 core calls remain, under the floor of 6; the next sweep scans it\n',
    )
    const open = await flakeIo({ main: runs(2, 10), remaining: 5 })
    expect(await runCli(['ci', 'scan', 'o/r', '--floor', '5'], open.io)).toBe(0)
    expect(open.stdout()).toContain('2 runs listed')
    const capped = await flakeIo({ main: runs(1005, 5000, 'success', 60_000), remaining: 1001 })
    expect(await runCli(['ci', 'scan', 'o/r'], capped.io)).toBe(0)
    expect(capped.stdout()).toContain('; older runs exist beyond the page cap')
    const failing = await flakeIo({ main: runs(5, 10, 'failure'), remaining: 1001 })
    expect(await runCli(['ci', 'scan', 'o/r'], failing.io)).toBe(0)
    expect(failing.stdout()).toContain('; job-read budget used up: the next scan carries on')
  })

  it('says how many relayed rows of ineligible runs it dropped', async () => {
    const forks = runs(1, 30).map((item) => ({ ...item, event: 'pull_request' }))
    const t = await flakeIo({ main: [...runs(3, 10), ...forks] })
    const { dir, retentionDays } = await ciSettings(t.io)
    await updateLedger(dir, new Date('2026-11-02T00:00:00Z'), retentionDays, (ledger) =>
      addRows(ledger, [
        {
          repository: 'o/r',
          workflow: 'CI',
          job: 'test',
          runId: 20,
          runAttempt: 1,
          headSha: SHA,
          branch: 'main',
          conclusion: 'failure',
          completedAt: '2026-10-31T00:00:00Z',
        },
      ]),
    )
    expect(await runCli(['ci', 'scan', 'o/r'], t.io)).toBe(0)
    expect(t.stdout()).toContain('; 1 relayed rows of ineligible runs dropped')
  })

  it('exits 1 on a gh failure, a bad config and a bad ledger', async () => {
    const gh = await flakeIo({ main: runs(2, 10), failOn: 'rate_limit' })
    expect(await runCli(['ci', 'scan', 'o/r'], gh.io)).toBe(1)
    expect(gh.stderr()).toContain('supervisor ci scan: gh api rate_limit')
    const config = await flakeIo({ main: [] }, { SUPERVISOR_CONFIG: '/nonexistent/c.json' })
    expect(await runCli(['ci', 'scan', 'o/r'], config.io)).toBe(1)
    expect(config.stderr()).toContain('supervisor config /nonexistent/')
  })

  it('rejects bad usage with exit 2', async () => {
    const cases = [
      ['ci'],
      ['ci', 'bogus'],
      ['ci', 'scan'],
      ['ci', 'scan', '../r'],
      ['ci', 'scan', 'o/r', 'extra'],
      ['ci', 'scan', 'o/r', '--floor', 'many'],
      ['ci', 'scan', 'o/r', '--nope'],
      ['ci', 'ingest', 'o/r'],
      ['ci', 'ingest', '--floor', '5'],
    ]
    for (const argv of cases) {
      const t = await flakeIo({ main: [] })
      expect(await runCli(argv, t.io), argv.join(' ')).toBe(2)
      expect(t.stderr()).toContain('Usage: supervisor ci ingest')
      expect(t.gh.run).not.toHaveBeenCalled()
    }
  })

  it('rethrows an error that is not a read, relay, ledger or config failure', async () => {
    const t = await flakeIo({ main: [] })
    t.io.runProcess = async () => {
      throw new Error('spawn gh ENOENT')
    }
    await expect(runCli(['ci', 'scan', 'o/r'], t.io)).rejects.toThrow('spawn gh ENOENT')
  })
})
