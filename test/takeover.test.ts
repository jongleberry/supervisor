import { clearLoopStop } from '../src/state/stop.js'
import { emptyLedger } from '../src/ci/ledger.js'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { afterEach, it, expect } from 'vitest'
import { loadConfig } from '../src/config/load.js'
import type { RunProcess } from '../src/state/process.js'
import { cleanupLoops, done, makeLoop, NOW, type Loop } from './helpers/loop.js'

afterEach(cleanupLoops)
const move = ['takeover', '--from', 'user@old-host']
const status = ['stop', '--status']
const live = { sweep: { id: 'a', startedAt: NOW } }

function ssh(source: Loop): RunProcess {
  return async (command, args) => {
    expect(command).toBe('ssh')
    expect(args.slice(0, -1)).toEqual(['-o', 'BatchMode=yes', '--', 'user@old-host'])
    expect(args.at(-1)).toContain('"$SHELL" -lc')
    const result = await source.cli(
      args.at(-1)!.split('exec supervisor ')[1]!.slice(0, -1).split(' '),
    )
    return done(result.stdout, result.code, result.stderr)
  }
}

it('uses the home file only for an absent local file', async () => {
  const home = join(homedir(), '.supervisor.json')
  const loop = await makeLoop()
  await expect(loadConfig({}, tmpdir())).rejects.toThrow(home)
  await writeFile(home, await readFile(loop.env.SUPERVISOR_CONFIG!))
  expect((await loadConfig({}, tmpdir())).path).toBe(home)
  delete loop.env.SUPERVISOR_CONFIG
  expect((await loop.cli(['config', 'validate'])).stdout).toContain(home)
  await expect(loadConfig({ SUPERVISOR_CONFIG: '/missing' }, tmpdir())).rejects.toThrow('/missing')
  const local = join(tmpdir(), '.supervisor.json')
  await writeFile(local, '{')
  await expect(loadConfig({}, tmpdir())).rejects.toThrow(local)
  await writeFile(local, (await readFile(home, 'utf8')) + ' ')
  expect((await loadConfig({}, tmpdir())).path).toBe(local)
})

it('previews without writes and transfers only portable state with distinct backups on retry', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  const schedule = { id: 'old', registeredAt: NOW, expiresAt: NOW, cron: '* * * * *' }
  await source.seed({ schedule, schedules: [schedule], lastSweepAt: NOW })
  await source.cli(['resume'])
  await writeFile(join(source.stateDir, 'hh-last.json'), '[]')
  await here.seed({})
  await writeFile(join(here.stateDir, 'ci-ledger.json'), '{}')
  await writeFile(join(here.stateDir, 'policy-log.jsonl'), 'local')
  const before = await readdir(here.stateDir)
  expect(await here.cli([...move, '--dry-run'], ssh(source))).toMatchObject({ code: 0 })
  expect(await readdir(here.stateDir)).toEqual(before)
  expect(await readdir(source.stateDir)).toEqual(['hh-last.json', 'state.json'])
  const result = await here.cli(move, ssh(source))
  expect(result).toMatchObject({ code: 0, stderr: '' })
  const { backup, stateDir } = JSON.parse(result.stdout)
  expect(stateDir).toBe(source.stateDir)
  expect(await readdir(backup)).toEqual(['ci-ledger.json', 'state.json'])
  expect(await here.state()).toEqual({ lastSweepAt: NOW })
  expect(await readdir(here.stateDir)).toEqual(['hh-last.json', 'policy-log.jsonl', 'state.json'])
  expect((await source.cli([...status, '--loop'])).code).toBe(3)
  expect((await here.cli([...status, '--loop'])).code).toBe(0)
  const previous = await source.cli(status)
  const other = await makeLoop()
  expect((await other.cli(move, ssh(source))).stderr).toContain('supervisor resume --loop')
  expect((await other.cli([...move, '--dry-run'], ssh(source))).stderr).toContain(
    'already handed off',
  )
  expect(await source.cli(status)).toEqual(previous)
  await source.cli(['resume', '--loop'])
  const retry = await here.cli(move, ssh(source))
  expect(JSON.parse(retry.stdout).backup).not.toBe(backup)
})

it('refuses bad arguments, full stops and active claims', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  for (const args of [
    ['takeover', '--from=-oProxyCommand'],
    ['stop', '--handoff'],
    ['stop', '--claim', 'x'],
    ['stop', '--loop', '--claim', 'x', '--status'],
    ['stop', '--loop', '--claim', 'x', '--reason', 'bad'],
  ]) {
    expect((await here.cli(args)).code).toBe(2)
  }
  await here.cli(['stop'])
  expect((await here.cli(move)).code).toBe(3)
  await here.cli(['resume'])
  await here.seed(live)
  expect((await here.cli(move)).stderr).toContain('live sweep')
  await here.seed({})
  await source.seed(live)
  const failure = await here.cli(move, ssh(source))
  expect(failure.stderr).toContain('live sweep')
  expect(failure.stderr).toContain('supervisor resume --loop')
  expect((await here.cli([...status, '--loop'])).code).toBe(3)
})

it('fails closed for missing binaries, old sources, unconfirmed stops and invalid files', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  await here.seed({})
  for (const [response, reason] of [
    [done('', 127, 'supervisor not found'), 'not found'],
    [done('{}'), '0.5.33'],
    [done('{"stateDir":"dir"}'), 'not confirmed'],
    [done('{"stateDir":"dir","loopStopped":true}'), 'not confirmed'],
  ] as const) {
    expect((await here.cli(move, async () => response)).stderr).toContain(reason)
  }
  expect(
    (await here.cli([...move, '--dry-run'], async () => done('{"stateDir":"dir"}'))).stderr,
  ).toContain('missing handoff')
  await source.seed({ schedules: 1 })
  expect((await here.cli(move, ssh(source))).stderr).toContain('schedules')
  await source.seed({})
  const ledger = join(source.stateDir, 'ci-ledger.json')
  await writeFile(ledger, '{')
  expect((await here.cli(move, ssh(source))).stderr).toContain('ci-ledger.json')
  await writeFile(ledger, '[]')
  expect((await here.cli(move, ssh(source))).stderr).toContain('not a CI ledger')
  await mkdir(join(source.stateDir, 'hh-last.json'))
  expect((await here.cli(move, ssh(source))).stderr).toContain('EISDIR')
  expect(await here.state()).toEqual({})
  expect((await here.cli([...status, '--loop'])).code).toBe(3)
})

it('preserves a newer local stop', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  await source.seed({})
  const result = await here.cli(move, async (command, args) => {
    await here.cli(['stop', '--loop', '--reason', 'maintenance'])
    return await ssh(source)(command, args)
  })
  expect(result.stderr).toContain('local stop changed')
  await expect(clearLoopStop(here.stateDir, 'previous')).rejects.toThrow('local stop changed')
  expect((await here.cli(status)).stdout).toContain('maintenance')
})

it('keeps the destination stopped if the source resumed during import', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  await source.seed({})
  await here.seed({ lastSweepAt: NOW })
  await writeFile(join(source.stateDir, 'hh-last.json'), '{}')
  await writeFile(join(source.stateDir, 'ci-ledger.json'), JSON.stringify(emptyLedger()))
  const result = await here.cli(move, async (command, args) => {
    if (args.at(-1)!.endsWith("stop --status'")) await source.cli(['resume', '--loop'])
    return await ssh(source)(command, args)
  })
  expect(result.stderr).toContain('source stop not confirmed')
  const backup = /backup=([^;]+)/.exec(result.stderr)![1]!
  expect(JSON.parse(await readFile(join(backup, 'state.json'), 'utf8'))).toEqual({
    lastSweepAt: NOW,
  })
  expect(await here.state()).toEqual({})
  expect((await here.cli([...status, '--loop'])).code).toBe(3)
})

it('admits one competing destination and lets only that unfinished attempt retry', async () => {
  const source = await makeLoop()
  await source.seed({ lastSweepAt: NOW })
  const ledger = join(source.stateDir, 'ci-ledger.json')
  await writeFile(ledger, '[]')
  const hosts = [await makeLoop(), await makeLoop()]
  for (const host of hosts) {
    await host.seed({})
    await writeFile(join(host.stateDir, 'ci-ledger.json'), 'original')
  }
  const results = await Promise.all(hosts.map((host) => host.cli(move, ssh(source))))
  expect(results.filter((r) => r.stderr.includes('already handed off'))).toHaveLength(1)
  const winner = hosts[results.findIndex((r) => r.stderr.includes('not a CI ledger'))]!
  expect(await winner.state()).toEqual({})
  expect(await readFile(join(winner.stateDir, 'ci-ledger.json'), 'utf8')).toBe('original')
  const prior = await source.cli(status)
  await writeFile(ledger, JSON.stringify({ ...emptyLedger(), version: 1 }))
  expect((await winner.cli(move, ssh(source))).code).toBe(0)
  expect(await source.cli(status)).toEqual(prior)
  expect(await winner.state()).toEqual({ lastSweepAt: NOW })
})

it('accepts an ordinary source stop but refuses a source mid-import', async () => {
  const source = await makeLoop(),
    here = await makeLoop()
  await source.seed({})
  await source.cli(['stop', '--loop', '--reason', 'Taking over loop from another target'])
  expect((await here.cli(move, ssh(source))).stderr).toContain('already handed off')
  await source.cli(['stop', '--loop', '--reason', 'paused'])
  expect((await here.cli(move, ssh(source))).code).toBe(0)
})
