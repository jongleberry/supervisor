import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({
  created: [] as unknown[],
  stack: [] as Array<{ transport?: string }>,
  answer: (_input: { transport?: string }): unknown => ({}),
}))

vi.mock('pr-shepherd', () => ({
  createPrShepherd: (options: unknown) => {
    calls.created.push(options)
    return {
      stack: async (input: { transport?: string }) => {
        calls.stack.push(input)
        return calls.answer(input)
      },
    }
  },
}))

const { shepherdStack } = await import('../src/cli/shepherd-stack.js')

const PULL = 'example-org/example-repo#7'
const stacked = { number: 3, position: 1, size: 1, baseRefName: 'main' }
const item = (extra: Record<string, unknown> = {}) => ({
  pr: 7,
  state: 'OPEN',
  headRefName: 'a',
  headRefOid: 'x',
  baseRefName: 'main',
  stack: stacked,
  ...extra,
})
const result = (prs: unknown[], extra: Record<string, unknown> = {}) => ({
  repo: 'example-org/example-repo',
  prs,
  ...extra,
})

describe('the default pr-shepherd stack read', () => {
  beforeEach(() => {
    calls.created.length = 0
    calls.stack.length = 0
  })

  it('reads the stack once through the typed API and keeps only the stacked layers', async () => {
    calls.answer = () =>
      result([
        item({ readyReceipt: true }),
        { pr: 9, state: 'OPEN', headRefName: 'z', headRefOid: 'y', baseRefName: 'main' },
      ])
    expect(await shepherdStack(PULL, '/work')).toEqual({
      repository: 'example-org/example-repo',
      layers: [
        {
          pr: 7,
          state: 'OPEN',
          position: 1,
          headRefName: 'a',
          headRefOid: 'x',
          baseRefName: 'main',
          stack: 3,
          stackBase: 'main',
          readyReceipt: true,
          inMergeQueue: false,
          queueRemoval: false,
          queueKnown: true,
          receiptRead: 'graphql',
        },
      ],
    })
    expect(calls.created).toEqual([{ cwd: '/work' }])
    expect(calls.stack).toEqual([{ refs: [PULL], noAutoMarkReady: true, readyDelaySeconds: 0 }])
  })

  it('carries the receipt, queue and queue-removal evidence of a layer', async () => {
    calls.answer = () =>
      result([
        item({
          readyReceipt: true,
          isInMergeQueue: true,
          queueRemoval: { reason: 'checks failed' },
        }),
      ])
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: true, inMergeQueue: true, queueRemoval: true })
  })

  it.each([
    ['the result marks REST', result([item({ readyReceipt: true })], { transport: 'rest' })],
    ['its rows mark REST', result([item({ readyReceipt: true, transport: 'rest' })])],
  ])('leaves queue state unknown, with no second read, when %s', async (_name, answer) => {
    calls.answer = () => answer
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ queueKnown: false, receiptRead: 'rest', readyReceipt: true })
    expect(calls.stack).toHaveLength(1)
  })

  it('never reads again for a missing receipt, which a second tick could mutate GitHub to find', async () => {
    calls.answer = () => result([item()])
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: false, receiptRead: 'graphql' })
    expect(calls.stack).toHaveLength(1)
    expect(calls.stack[0]).not.toHaveProperty('transport')
  })
})
