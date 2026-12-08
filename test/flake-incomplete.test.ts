import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { flakeIo, runs } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'

const BASE = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--job', 'test']

afterEach(cleanupLoops)

describe('supervisor flake status after an incomplete scan', () => {
  it('reads the ledger as it is, and says so, when the scan is held', async () => {
    const t = await flakeIo({ main: runs(3, 10), remaining: 10 })
    expect(await runCli([...BASE, '--json'], t.io)).toBe(0)
    expect(t.stderr()).toContain('scan held, 10 core calls remain, under the floor of 1000')
    expect(JSON.parse(t.stdout())).toMatchObject({
      runsRead: 0,
      greenRunsSince: 0,
      closable: false,
      incomplete: expect.stringContaining('the scan was held (10 core calls remain'),
    })
    expect(t.gh.calls).toEqual([['api', 'rate_limit', '--jq', '.resources.core.remaining']])
  })

  it('tells a stateless check to set a stateDir so the scan can finish', async () => {
    const history = { main: runs(3, 10, 'failure'), remaining: 1003 }
    const t = await flakeIo(history, { SUPERVISOR_CONFIG: undefined })
    expect(await runCli(BASE, t.io)).toBe(0)
    expect(t.stdout()).toContain('set stateDir in the config so the scan can resume and finish')
    const kept = await flakeIo(history)
    await runCli(BASE, kept.io)
    expect(kept.stdout()).not.toContain('set stateDir')
  })

  it('never reports closable after a scan that stopped early or was cut off', async () => {
    const failing = runs(2, 500, 'failure')
    const many = await flakeIo({ main: [...runs(25, 100), ...failing], remaining: 1003 })
    expect(await runCli([...BASE, '--close-after', '3'], many.io)).toBe(0)
    expect(many.stdout()).toContain('not closable')
    expect(many.stdout()).toContain('incomplete: the scan stopped at its job-read budget')
    const capped = await flakeIo({ main: runs(1100, 5000, 'success', 60_000) })
    expect(await runCli([...BASE, '--close-after', '3', '--json'], capped.io)).toBe(0)
    expect(JSON.parse(capped.stdout())).toMatchObject({
      closable: false,
      incomplete: 'older runs exist beyond the scan page cap',
    })
  })
})
