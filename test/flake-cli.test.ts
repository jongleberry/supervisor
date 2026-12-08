import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { flakeIo, runs, type FakeHistory } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'

const BASE = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--job', 'test']

afterEach(cleanupLoops)

function history(greens: number): FakeHistory {
  const main = runs(greens + 2, 100)
  main[greens]!.job = 'failure'
  return { main }
}

describe('supervisor flake status', () => {
  it('prints help, in the usage line of the root help and for each way to ask', async () => {
    for (const argv of [
      ['flake', '--help'],
      ['flake', '-h'],
      [...BASE, '--help'],
    ]) {
      const t = await flakeIo({ main: [] })
      expect(await runCli(argv, t.io)).toBe(0)
      expect(t.stdout()).toContain('Usage: supervisor flake status <owner>/<repo>')
      expect(t.stdout()).toContain('--exclude-run <id>')
    }
    const root = await flakeIo({ main: [] })
    await runCli(['--help'], root.io)
    expect(root.stdout()).toContain('flake status <owner>/<repo>')
    expect(root.stdout()).toContain('ci scan <owner>/<repo>')
  })

  it('reports not closable at N-1 green runs with the default threshold of 20', async () => {
    const t = await flakeIo(history(19))
    expect(await runCli(BASE, t.io)).toBe(0)
    expect(t.stdout()).toContain(
      'not closable (19 green runs since the last occurrence, threshold 20)',
    )
    expect(t.stdout()).toContain('last failure: 2026-')
    expect(t.stdout()).toContain('(failure)')
    expect(t.stdout()).toContain('pass-on-retry: 0')
    expect(t.stdout()).toContain('excluded runs: none')
  })

  it('reports closable at N green runs', async () => {
    const t = await flakeIo(history(20))
    expect(await runCli(BASE, t.io)).toBe(0)
    expect(t.stdout()).toContain('job "test": closable (20 green runs')
  })

  it('prints JSON with pass-on-retry, an excluded run and no last failure', async () => {
    const main = runs(3, 10)
    main[1] = { ...main[1]!, attempt: 2, earlier: [{ job: 'failure' }] }
    const t = await flakeIo({ main })
    expect(
      await runCli([...BASE, '--exclude-run', '8', '--exclude-run', '9', '--json'], t.io),
    ).toBe(0)
    const status = JSON.parse(t.stdout())
    expect(status).toMatchObject({
      repository: 'o/r',
      greenRunsSince: 1,
      closable: false,
      excluded: [9, 8],
      runsRead: 1,
      lastFailure: null,
    })
    const plain = await flakeIo({ main })
    await runCli([...BASE, '--close-after', '1', '--exclude-run', '10'], plain.io)
    expect(plain.stdout()).toContain('pass-on-retry: 1\n  2026-')
    expect(plain.stdout()).toContain('(pass-on-retry)')
    expect(plain.stdout()).toContain('excluded runs: 10')
  })

  it('notes a read that hit the scan page cap', async () => {
    const t = await flakeIo({ main: runs(1100, 5000, 'success', 60_000) })
    expect(await runCli([...BASE, '--close-after', '100'], t.io)).toBe(0)
    expect(t.stdout()).toContain('runs read: 1000 (older runs exist beyond the cap)')
  })

  it('takes the threshold from flake.closeAfterGreenRuns in the config', async () => {
    const t = await flakeIo(history(2))
    const path = t.io.env.SUPERVISOR_CONFIG!
    const config = JSON.parse(await readFile(path, 'utf8'))
    await writeFile(path, JSON.stringify({ ...config, flake: { closeAfterGreenRuns: 2 } }))
    expect(await runCli(BASE, t.io)).toBe(0)
    expect(t.stdout()).toContain('closable (2 green runs since the last occurrence, threshold 2)')
    await writeFile(path, '{}')
    const invalid = await flakeIo(history(2), { SUPERVISOR_CONFIG: path })
    expect(await runCli(BASE, invalid.io)).toBe(1)
    expect(invalid.stderr()).toContain('supervisor flake status: supervisor config')
  })

  it('fails when the config named by $SUPERVISOR_CONFIG is missing', async () => {
    const t = await flakeIo(history(2), { SUPERVISOR_CONFIG: '/nonexistent/supervisor.json' })
    expect(await runCli(BASE, t.io)).toBe(1)
    expect(t.stderr()).toContain('supervisor flake status: supervisor config /nonexistent/')
    expect(t.stdout()).toBe('')
  })

  it('works with no config at all, with the default threshold, storing nothing', async () => {
    const t = await flakeIo(history(19), { SUPERVISOR_CONFIG: undefined })
    expect(await runCli(BASE, t.io)).toBe(0)
    expect(t.stdout()).toContain(
      'not closable (19 green runs since the last occurrence, threshold 20)',
    )
  })

  it('keeps the ledger in memory when the config has no stateDir', async () => {
    const t = await flakeIo(history(20))
    const path = t.io.env.SUPERVISOR_CONFIG!
    const { stateDir: _dropped, ...config } = JSON.parse(await readFile(path, 'utf8'))
    await writeFile(path, JSON.stringify(config))
    expect(await runCli(BASE, t.io)).toBe(0)
    expect(t.stdout()).toContain('job "test": closable (20 green runs')
    await expect(readFile(`${t.loop.stateDir}/ci-ledger.json`)).rejects.toThrow(/ENOENT/)
  })

  it('fails with a clear error and exit 1 when gh fails', async () => {
    for (const failOn of ['rate_limit', 'repos/o/r', '/runs?', '/jobs?']) {
      const t = await flakeIo({ ...history(3), failOn })
      expect(await runCli(BASE, t.io)).toBe(1)
      expect(t.stderr()).toMatch(/^supervisor flake status: gh api \S+ .*exited 1: HTTP 502/)
      expect(t.stdout()).toBe('')
    }
  })

  it('reads the ledger as it is, and says so, when the scan is held', async () => {
    const t = await flakeIo({ ...history(3), remaining: 10 })
    expect(await runCli([...BASE, '--json'], t.io)).toBe(0)
    expect(t.stderr()).toContain('scan held, 10 core calls remain, under the floor of 1000')
    expect(JSON.parse(t.stdout())).toMatchObject({ runsRead: 0, greenRunsSince: 0 })
    expect(t.gh.calls).toEqual([['api', 'rate_limit', '--jq', '.resources.core.remaining']])
  })

  it('only reads: every gh call is a GET to an api endpoint', async () => {
    const t = await flakeIo(history(3))
    await runCli(BASE, t.io)
    expect(t.gh.calls.length).toBeGreaterThan(3)
    for (const args of t.gh.calls) {
      expect(args[0]).toBe('api')
      expect(args).not.toContain('-X')
      expect(args).not.toContain('--method')
      expect(args).not.toContain('-f')
      expect(args).not.toContain('-F')
    }
  })

  it('rejects bad usage with exit 2', async () => {
    const cases: string[][] = [
      ['flake'],
      ['flake', 'bogus'],
      ['flake', 'status'],
      ['flake', 'status', 'o/r', 'extra', '--workflow', 'ci.yml', '--job', 'test'],
      ['flake', 'status', '../r', '--workflow', 'ci.yml', '--job', 'test'],
      ['flake', 'status', 'o/r', '--job', 'test'],
      ['flake', 'status', 'o/r', '--workflow', '../ci.yml', '--job', 'test'],
      ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--close-after', '5'],
      [...BASE.slice(0, -1), ''],
      [...BASE, '--exclude-run', 'abc'],
      [...BASE, '--close-after', '0'],
      [...BASE, '--close-after', '1000'],
      [...BASE, '--nope'],
    ]
    for (const argv of cases) {
      const t = await flakeIo({ main: [] })
      expect(await runCli(argv, t.io), argv.join(' ')).toBe(2)
      expect(t.stderr()).toContain('Usage: supervisor flake status')
      expect(t.gh.run).not.toHaveBeenCalled()
    }
  })

  it('rethrows an error that is not a read, ledger or config failure', async () => {
    const t = await flakeIo({ main: [] })
    t.io.runProcess = async () => {
      throw new Error('spawn gh ENOENT')
    }
    await expect(runCli(BASE, t.io)).rejects.toThrow('spawn gh ENOENT')
  })

  it('exits 1 when the ledger file is not a ledger', async () => {
    const t = await flakeIo(history(2))
    await mkdir(t.loop.stateDir, { recursive: true })
    await writeFile(`${t.loop.stateDir}/ci-ledger.json`, '{"nope":1}')
    expect(await runCli(BASE, t.io)).toBe(1)
    expect(t.stderr()).toContain('is not a CI ledger')
  })
})
