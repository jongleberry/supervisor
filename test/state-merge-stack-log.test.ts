import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'
import { ALLOWED, REPO, sha, STACK, WHO, stackReady } from './helpers/merge-stack.js'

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

describe('supervisor state merge-stack decision log', () => {
  let loop: Loop
  const run = async () =>
    await loop.cli(['state', 'merge-stack', '--pr', `${REPO}#8`, ...WHO], undefined, undefined, {
      shepherdStatus: stackReady,
      shepherdStack: async () => ({ repository: REPO, layers: STACK() }),
    })

  beforeEach(async () => {
    loop = await makeLoop()
    check.fn.mockReset().mockResolvedValue(ALLOWED)
  })
  afterEach(cleanupLoops)

  it('logs every layer as recorded once the records are written', async () => {
    check.fn.mockImplementation(async (ref: string, head: string) => ({
      ...ALLOWED,
      check: {
        ...ALLOWED.check,
        pull: { repository: REPO, number: Number(ref.split('#')[1]), head },
      },
    }))
    expect((await run()).code).toBe(0)
    const text = await readFile(join(loop.stateDir, 'policy-log.jsonl'), 'utf8')
    const logged = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(logged).toHaveLength(3)
    expect(logged.map((e) => [e.pr, e.head, e.source, e.recorded])).toEqual([
      [`${REPO}#7`, sha('a'), 'merge-stack', true],
      [`${REPO}#8`, sha('b'), 'merge-stack', true],
      [`${REPO}#9`, sha('c'), 'merge-stack', true],
    ])
  })

  it('logs the layers that passed as not recorded when a later one is refused', async () => {
    check.fn
      .mockResolvedValueOnce(ALLOWED)
      .mockRejectedValueOnce(new Error('merge-record: no rule'))
    expect((await run()).code).toBe(1)
    const text = await readFile(join(loop.stateDir, 'policy-log.jsonl'), 'utf8')
    expect(JSON.parse(text.trim())).toMatchObject({ source: 'merge-stack', recorded: false })
  })
})
