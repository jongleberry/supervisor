import { afterEach, expect, it } from 'vitest'
import type { RunProcess } from '../src/state/process.js'
import { cleanupLoops, done, makeLoop, type Loop } from './helpers/loop.js'

afterEach(cleanupLoops)
const status = ['stop', '--status']
const move = ['takeover', '--from', 'source']

function runner(source: Loop): RunProcess {
  return async (_, args) => {
    const result = await source.cli(
      args.at(-1)!.split('exec supervisor ')[1]!.slice(0, -1).split(' '),
    )
    return done(result.stdout, result.code, result.stderr)
  }
}

it('distinguishes a full stop from an unsupported preview', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  await source.seed({})
  await source.cli(['stop'])
  const preview = [...move, '--dry-run']
  const stopped = await here.cli(preview, runner(source))
  expect(stopped.code).toBe(1)
  expect(stopped.stderr).toContain('fully stopped')
  expect(stopped.stderr).not.toContain('0.5.33')
  const old = await here.cli(preview, async () => done('', 2, 'unknown option'))
  expect(old.stderr).toContain('0.5.33')
})

it('fails closed when the losing claim owns the destination stop', async () => {
  const here = await makeLoop(),
    source = await makeLoop()
  await source.seed({})
  await here.seed({ lastSweepAt: '2026-01-01T00:00:00Z' })
  const before = await here.state()
  const ssh = runner(source)
  const first = await here.cli(move, async (command, args, options) => {
    if (!args.at(-1)!.includes('--claim')) return ssh(command, args, options)
    // A second alias for the same source writes its stop before the first claim arrives.
    let winner
    const second = await here.cli(['takeover', '--from', 'alias'], async (...request) => {
      winner = await ssh(command, args, options)
      expect(winner.code).toBe(0)
      return ssh(...request)
    })
    expect(second.stderr).toContain('already handed off')
    return winner!
  })
  expect(first.stderr).toContain('local stop changed')
  const local = JSON.parse((await here.cli(status)).stdout)
  const remote = JSON.parse((await source.cli(status)).stdout)
  expect(local.loopReason).toContain('Taking over loop from alias')
  expect(remote.loopReason).toMatch(/^loop-moved-by-takeover-/)
  expect(local.loopReason).not.toContain(remote.loopReason.slice('loop-moved-by-takeover-'.length))
  expect(await here.state()).toEqual(before)
})
