import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StackLayer } from '../src/state/merge-stack.js'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'
import { ALLOWED, layer, REPO, STACK, WHO } from './helpers/merge-stack.js'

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
  it.each([
    ['has no current receipt', { readyReceipt: false }, 'no current READY receipt'],
    ['is already queued', { inMergeQueue: true }, 'already in the merge queue'],
    ['was removed from the queue', { queueRemoval: true }, 'removal is not acknowledged'],
    ['has unknown queue state', { queueKnown: false }, 'merge-queue state could not be read'],
  ])('refuses a layer that %s, naming it, and records nothing', async (_name, extra, message) => {
    reads.push([layer(7, 1), layer(8, 2, extra), layer(9, 3)])
    check.fn.mockResolvedValue(ALLOWED)
    const refused = await run()
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(`merge-stack: ${REPO}#8 is refused, so no layer is recorded`)
    expect(refused.stderr).toContain(message)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it.each([
    ['a removal reported only at the final read', { queueRemoval: true }, 'not acknowledged'],
    ['a receipt gone stale at the final read', { readyReceipt: false }, 'no current READY receipt'],
  ])('refuses %s, and records nothing', async (_name, change, message) => {
    reads.push(STACK(), [layer(7, 1), layer(8, 2, change), layer(9, 3)])
    check.fn.mockResolvedValue(ALLOWED)
    const refused = await run()
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(`${REPO}#8 is held at the final read`)
    expect(refused.stderr).toContain(message)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
