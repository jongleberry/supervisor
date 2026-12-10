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

  it('reads the stack through the typed API and keeps only the stacked layers', async () => {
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

  it('does not read again for a layer that is merged or has a receipt', async () => {
    calls.answer = () => result([item({ readyReceipt: true }), item({ pr: 8, state: 'MERGED' })])
    await shepherdStack(PULL, '/work')
    expect(calls.stack).toHaveLength(1)
  })
})

describe('a receipt over the other transport', () => {
  beforeEach(() => {
    calls.stack.length = 0
  })

  it('counts a REST receipt the GraphQL read could not verify, for the same layer', async () => {
    calls.answer = ({ transport }) =>
      result(
        [item(transport === 'rest' ? { readyReceipt: true } : {})],
        transport === 'rest' ? { transport: 'rest' } : {},
      )
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: true, receiptRead: 'graphql and rest' })
    expect(calls.stack.map((call) => call.transport)).toEqual([undefined, 'rest'])
  })

  it('counts a GraphQL receipt the REST read could not verify, for the same layer', async () => {
    calls.answer = ({ transport }) =>
      result(
        [item(transport === 'graphql' ? { readyReceipt: true } : {})],
        transport === 'graphql' ? {} : { transport: 'rest' },
      )
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: true, receiptRead: 'rest and graphql' })
    expect(calls.stack.map((call) => call.transport)).toEqual([undefined, 'graphql'])
  })

  it('keeps the layer unproven when neither transport verifies it', async () => {
    calls.answer = () => result([item()])
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: false, receiptRead: 'graphql and rest' })
  })

  it.each([
    ['head', { headRefOid: 'moved' }],
    ['head branch', { headRefName: 'moved' }],
    ['base branch', { baseRefName: 'moved' }],
    ['stack', { stack: { ...stacked, number: 4 } }],
    ['stack trunk', { stack: { ...stacked, baseRefName: 'release' } }],
    ['number', { pr: 70 }],
  ])('does not count a receipt of a layer whose %s differs', async (_name, change) => {
    calls.answer = ({ transport }) =>
      result([item(transport === 'rest' ? { ...change, readyReceipt: true } : {})])
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: false })
    expect(layers[0]!.receiptRead).toContain('layer changed')
  })

  it('holds the layer for queue evidence from either read', async () => {
    calls.answer = ({ transport }) =>
      result([
        transport === 'rest'
          ? item({ readyReceipt: true, isInMergeQueue: true, queueRemoval: { reason: 'r' } })
          : item(),
      ])
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({
      readyReceipt: true,
      inMergeQueue: true,
      queueRemoval: true,
    })
  })

  it('names the transport used when the other read fails', async () => {
    calls.answer = ({ transport }) => {
      if (transport === 'rest') throw new Error('rate limited')
      return result([item()])
    }
    const { layers } = await shepherdStack(PULL, '/work')
    expect(layers[0]).toMatchObject({
      readyReceipt: false,
      receiptRead: 'graphql (the rest read failed)',
    })
  })
})
