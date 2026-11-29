import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StackLayer } from '../src/state/merge-stack.js'
import { cleanupLoops, makeLoop, NOW, type Loop } from './helpers/loop.js'

const check = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/state/merge-check.js', () => ({
  checkedForRecord: check.fn,
  refuse: (message: string) => {
    throw new Error(message)
  },
}))

const dflt = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/cli/shepherd-stack.js', () => ({ shepherdStack: dflt.fn }))

const REPO = 'example-org/example-repo'
const sha = (c: string) => c.repeat(40)
const layer = (pr: number, position: number, extra: Partial<StackLayer> = {}): StackLayer => ({
  pr,
  state: 'OPEN',
  position,
  headRefName: `branch-${pr}`,
  headRefOid: sha('abc'[position - 1] ?? 'd'),
  baseRefName: position === 1 ? 'main' : `branch-${pr - 1}`,
  stack: 3,
  stackBase: 'main',
  ...extra,
})
const STACK = () => [layer(7, 1), layer(8, 2), layer(9, 3)]
const ALLOWED = {
  rules: [{ purpose: 'p', sourceFile: 'f' }],
  classifiers: {},
  seats: [],
  readiness: { ready: true, action: 'merge' },
}
const WHO = ['--review', 'reviewer approved', '--always-human', 'clear, checker']

describe('supervisor state merge-stack', () => {
  let loop: Loop
  const reads: StackLayer[][] = []
  const run = async (extra: string[] = [], pr = `${REPO}#8`) =>
    await loop.cli(['state', 'merge-stack', '--pr', pr, ...WHO, ...extra], undefined, undefined, {
      shepherdStack: async () => ({ repository: REPO, layers: reads.shift() ?? STACK() }),
    })

  beforeEach(async () => {
    loop = await makeLoop()
    reads.length = 0
    check.fn.mockReset().mockResolvedValue(ALLOWED)
  })
  afterEach(cleanupLoops)

  it('records every layer at its live head and prints the guarded merge', async () => {
    reads.push([...STACK(), layer(6, 0, { state: 'MERGED' })].reverse())
    const done = await run()
    expect(done).toMatchObject({ code: 0, stderr: '' })
    const stored = (await loop.state()).mergeRecords
    expect(stored.map((r: { pr: string; head: string }) => [r.pr, r.head])).toEqual([
      [`${REPO}#7`, sha('a')],
      [`${REPO}#8`, sha('b')],
      [`${REPO}#9`, sha('c')],
    ])
    expect(stored[0]).toEqual({
      ...ALLOWED,
      pr: `${REPO}#7`,
      head: sha('a'),
      at: NOW,
      review: 'reviewer approved',
      alwaysHuman: 'clear, checker',
    })
    const out = JSON.parse(done.stdout)
    expect(out.records).toEqual(stored)
    expect(out.merge.slice(0, 4)).toEqual(['pr-shepherd', 'apply', 'merge', `${REPO}#9`])
    expect(out.merge).toContain(sha('c'))
    const guard = JSON.parse(out.merge[out.merge.indexOf('--expected-stack') + 1])
    expect(guard).toEqual({
      number: 3,
      baseRefName: 'main',
      prefix: [
        { pr: 7, headRefName: 'branch-7', headRefOid: sha('a'), baseRefName: 'main' },
        { pr: 8, headRefName: 'branch-8', headRefOid: sha('b'), baseRefName: 'branch-7' },
        { pr: 9, headRefName: 'branch-9', headRefOid: sha('c'), baseRefName: 'branch-8' },
      ],
    })
    expect(out.command).toMatch(
      /^pr-shepherd apply merge example-org\/example-repo#9 --require-sha c+ /,
    )
    expect(out.command).toContain(`--expected-stack '{"number":3`)
    expect(check.fn).toHaveBeenCalledTimes(3)
  })

  it('quotes a branch name with a quote in the printed command', async () => {
    const quoted = () => [layer(7, 1, { headRefName: "it's" })]
    reads.push(quoted(), quoted())
    const out = JSON.parse((await run([], `${REPO}#7`)).stdout)
    expect(out.command).toContain(String.raw`it'\''s`)
  })

  it('records nothing when one layer is refused', async () => {
    check.fn
      .mockResolvedValueOnce(ALLOWED)
      .mockRejectedValueOnce(new Error('merge-record: no rule'))
    const refused = await run()
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(`merge-stack: ${REPO}#8 is refused, so no layer is recorded`)
    expect(refused.stderr).toContain('no rule')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a layer that was pushed after its check, and records nothing', async () => {
    const moved = STACK()
    moved[1]!.headRefOid = sha('f')
    reads.push(STACK(), moved)
    const refused = await run()
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('the stack changed')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a layer added after the listing, and records nothing', async () => {
    reads.push(STACK(), [...STACK(), layer(10, 4)])
    const refused = await run()
    expect(refused).toMatchObject({ code: 1 })
    expect(refused.stderr).toContain('the stack changed')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses while the stop switch is set, before any read', async () => {
    await loop.cli(['stop', '--reason', 'pause'])
    const stopped = await run()
    expect(stopped).toMatchObject({ code: 3, stdout: '' })
    expect(stopped.stderr).toMatch(/^supervisor state merge-stack: stopped by .+ \(pause\); /)
    expect(check.fn).not.toHaveBeenCalled()
  })

  it('refuses a stop set during the checks, under the lock', async () => {
    check.fn.mockImplementationOnce(async () => {
      await loop.cli(['stop', '--reason', 'mid-check'])
      return ALLOWED
    })
    const stopped = await run()
    expect(stopped).toMatchObject({ code: 3, stdout: '' })
    expect(stopped.stderr).toContain('mid-check')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a pull request that is in no open stack, or in one of several', async () => {
    reads.push([layer(7, 1, { state: 'MERGED' })])
    expect((await run()).stderr).toContain('is in no open native stack')
    reads.push(STACK())
    expect((await run([], `${REPO}#42`)).stderr).toContain('is not one of the open layers')
    reads.push([layer(7, 1), layer(8, 2, { stack: 4 }), layer(9, 3)])
    expect((await run()).stderr).toContain('is not one of the open layers of one native stack')
    expect(check.fn).not.toHaveBeenCalled()
  })

  it('hands each layer its own classifier file when the directory has one', async () => {
    const dir = join(loop.stateDir, '..', 'classifiers')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, '8.json'), '{}')
    expect((await run(['--classifiers', dir])).code).toBe(0)
    expect(check.fn.mock.calls.map((call) => call[2])).toEqual([
      undefined,
      join(dir, '8.json'),
      undefined,
    ])
  })

  it('exits 2 on a missing, empty or malformed argument', async () => {
    const bare = await loop.cli(['state', 'merge-stack', '--pr', `${REPO}#8`])
    expect(bare).toMatchObject({ code: 2 })
    expect(bare.stderr).toContain('--review is required')
    const empty = await loop.cli(['state', 'merge-stack', '--pr', ' ', ...WHO])
    expect(empty.stderr).toContain('--pr must not be empty')
    const bad = await run([], 'nope')
    expect(bad).toMatchObject({ code: 1 })
    expect(bad.stderr).toContain("--pr 'nope' must look like owner/repo#N")
  })

  it('reads the stack through the default pr-shepherd read when none is given', async () => {
    dflt.fn.mockResolvedValue({ repository: REPO, layers: [layer(7, 1)] })
    const done = await loop.cli(['state', 'merge-stack', '--pr', `${REPO}#7`, ...WHO])
    expect(done.code).toBe(0)
    expect(dflt.fn).toHaveBeenCalledWith(`${REPO}#7`, process.cwd())
  })

  it('names the config it needs when there is none', async () => {
    delete loop.env.SUPERVISOR_CONFIG
    const refused = await run()
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain('merge-stack runs the policy check itself')
  })
})
