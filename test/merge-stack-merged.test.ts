import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config/load.js'
import type { StackLayer } from '../src/shepherd/stack.js'
import { cleanupLoops, makeLoop, NOW, type Loop } from './helpers/loop.js'
import { ALLOWED, layer, REPO, sha, STACK, WHO, stackReady } from './helpers/merge-stack.js'

const check = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/merge/check.js', () => ({
  checkedForRecord: check.fn,
  refuse: (message: string) => {
    throw new Error(message)
  },
}))

vi.mock('../src/merge/stack-review.js', () => ({
  trustedReviewer: async (arg: string | undefined) => arg ?? 'reviewer',
  approvedReviews: async (_repository: string, layers: { pr: number }[]) =>
    new Map(layers.map((l) => [l.pr, `reviewer approved ${l.pr}`])),
}))

describe('supervisor merge stack on a partly merged stack', () => {
  let loop: Loop
  const reads: StackLayer[][] = []
  const run = async (extra: string[] = [], pr = `${REPO}#8`) =>
    await loop.cli(['merge', 'stack', '--pr', pr, ...WHO, ...extra], undefined, undefined, {
      shepherdStatus: stackReady,
      shepherdStack: async () => ({ repository: REPO, layers: reads.shift() ?? STACK() }),
    })

  beforeEach(async () => {
    loop = await makeLoop()
    reads.length = 0
    check.fn.mockReset().mockResolvedValue(ALLOWED)
  })
  afterEach(cleanupLoops)

  it('records every layer at its live head and prints the guarded merge', async () => {
    const partly = () => [...STACK(), layer(6, 0, { state: 'MERGED' })].reverse()
    reads.push(partly(), partly())
    const done = await run()
    expect(done).toMatchObject({ code: 0, stderr: '' })
    const stored = (await loop.state()).mergeRecords
    expect(stored.map((r: { pr: string; head: string }) => [r.pr, r.head])).toEqual([
      [`${REPO}#7`, sha('a')],
      [`${REPO}#8`, sha('b')],
      [`${REPO}#9`, sha('c')],
    ])
    const { check: _check, ...rest } = ALLOWED
    expect(stored[0]).toEqual({
      ...rest,
      pr: `${REPO}#7`,
      head: sha('a'),
      at: NOW,
      review: 'reviewer approved 7',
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
        { pr: 6, headRefName: 'branch-6', headRefOid: sha('d'), baseRefName: 'branch-5' },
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

  it.each([
    ['first', 0],
    ['final', 1],
  ])('holds and logs a bottom open layer off the trunk on the %s read', async (_name, at) => {
    const off = () => [
      layer(6, 0, { state: 'MERGED' }),
      layer(7, 1, { baseRefName: 'branch-6' }),
      layer(8, 2),
    ]
    const ok = [layer(6, 0, { state: 'MERGED' }), layer(7, 1), layer(8, 2)]
    reads.push(...(at === 0 ? [off()] : [ok, off()]))
    const refused = await run()
    expect(refused.stderr).toContain('#7 targets branch-6, not the trunk main')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
    const held = JSON.parse(
      (await loop.cli(['policy', 'log', '--json', '--outcome', 'held'])).stdout,
    )
    expect(held).toMatchObject([{ pr: `${REPO}#7`, outcome: 'held', source: 'merge-stack' }])
    expect(held[0].hold).toContain('targets branch-6')
  })

  it('refuses a stack with a layer closed without merging', async () => {
    reads.push([layer(6, 0, { state: 'CLOSED' }), ...STACK()])
    const refused = await run()
    expect(refused.stderr).toContain('closed without merging')
    expect(check.fn).not.toHaveBeenCalled()
  })

  it('keeps the original error as the cause of a refused layer', async () => {
    const cause = new Error('boom')
    check.fn.mockRejectedValueOnce(cause)
    const { recordStackMerge } = await import('../src/merge/index.js')
    const ctx = {
      dir: loop.stateDir,
      env: loop.env,
      loaded: await loadConfig(loop.env, process.cwd()),
      shepherdStatus: stackReady,
      shepherdStack: async () => ({ repository: REPO, layers: STACK() }),
    }
    const error = await recordStackMerge(
      { pr: `${REPO}#8`, alwaysHuman: 'clear, checker' },
      ctx as never,
    ).catch((e: unknown) => e)
    expect((error as Error).cause).toBe(cause)
  })
})
