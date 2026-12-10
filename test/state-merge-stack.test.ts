import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StackLayer } from '../src/state/merge-stack.js'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'
import { ALLOWED, layer, REPO, sha, STACK, WHO } from './helpers/merge-stack.js'

const check = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/state/merge-check.js', () => ({
  checkedForRecord: check.fn,
  refuse: (message: string) => {
    throw new Error(message)
  },
}))

vi.mock('../src/state/merge-stack-review.js', () => ({
  trustedReviewer: async (arg: string | undefined) => arg ?? 'reviewer',
  approvedReviews: async (_repository: string, layers: { pr: number }[]) =>
    new Map(layers.map((l) => [l.pr, `reviewer approved ${l.pr}`])),
}))

const dflt = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/cli/shepherd-stack.js', () => ({ shepherdStack: dflt.fn }))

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

  it('quotes a branch name with a quote in the printed command', async () => {
    const quoted = () => [layer(7, 1, { headRefName: "it's" })]
    reads.push(quoted(), quoted())
    const out = JSON.parse((await run([], `${REPO}#7`)).stdout)
    expect(out.command).toContain(String.raw`it'\''s`)
  })

  it('logs every layer as recorded once the records are written', async () => {
    expect((await run()).code).toBe(0)
    const text = await readFile(join(loop.stateDir, 'policy-log.jsonl'), 'utf8')
    const logged = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(logged).toHaveLength(3)
    expect(logged).toMatchObject(Array(3).fill({ source: 'merge-stack', recorded: true }))
  })

  it('logs the layers that passed as not recorded when a later one is refused', async () => {
    check.fn
      .mockResolvedValueOnce(ALLOWED)
      .mockRejectedValueOnce(new Error('merge-record: no rule'))
    expect((await run()).code).toBe(1)
    const text = await readFile(join(loop.stateDir, 'policy-log.jsonl'), 'utf8')
    expect(JSON.parse(text.trim())).toMatchObject({ source: 'merge-stack', recorded: false })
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

  it.each([
    ['number', { stack: 4 }],
    ['base', { stackBase: 'release' }],
  ])(
    'refuses a stack whose %s changed between the reads, and records nothing',
    async (_, extra) => {
      reads.push(
        STACK(),
        STACK().map((l) => ({ ...l, ...extra })),
      )
      const refused = await run()
      expect(refused).toMatchObject({ code: 1, stdout: '' })
      expect(refused.stderr).toContain('the stack changed')
      await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
    },
  )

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

  it('ignores the loop-only switch', async () => {
    await loop.cli(['stop', '--loop'])
    expect((await run()).code).not.toBe(3)
    expect(check.fn).toHaveBeenCalled()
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
    expect(bare.stderr).toContain('--always-human is required')
    const old = await loop.cli([
      'state',
      'merge-stack',
      '--pr',
      `${REPO}#8`,
      '--review',
      'x',
      ...WHO,
    ])
    expect(old).toMatchObject({ code: 2 })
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
