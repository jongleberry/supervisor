import { describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({
  created: [] as unknown[],
  stack: [] as unknown[],
  next: {} as unknown,
}))

vi.mock('pr-shepherd', () => ({
  createPrShepherd: (options: unknown) => {
    calls.created.push(options)
    return {
      stack: async (input: unknown) => {
        calls.stack.push(input)
        return calls.next
      },
    }
  },
}))

const { shepherdStack } = await import('../src/cli/shepherd-stack.js')

describe('the default pr-shepherd stack read', () => {
  it('reads the stack through the typed API and keeps only the stacked layers', async () => {
    calls.next = {
      repo: 'example-org/example-repo',
      prs: [
        {
          pr: 7,
          state: 'OPEN',
          headRefName: 'a',
          headRefOid: 'x',
          baseRefName: 'main',
          stack: { number: 3, position: 1, size: 1, baseRefName: 'main' },
        },
        { pr: 9, state: 'OPEN', headRefName: 'z', headRefOid: 'y', baseRefName: 'main' },
      ],
    }
    expect(await shepherdStack('example-org/example-repo#7', '/work')).toEqual({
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
          readyReceipt: false,
          inMergeQueue: false,
          queueRemoval: false,
        },
      ],
    })
    expect(calls.created).toEqual([{ cwd: '/work' }])
    expect(calls.stack).toEqual([
      { refs: ['example-org/example-repo#7'], noAutoMarkReady: true, readyDelaySeconds: 0 },
    ])
  })

  it('carries the receipt, queue and queue-removal evidence of a layer', async () => {
    calls.next = {
      repo: 'example-org/example-repo',
      prs: [
        {
          pr: 7,
          state: 'OPEN',
          headRefName: 'a',
          headRefOid: 'x',
          baseRefName: 'main',
          readyReceipt: true,
          isInMergeQueue: true,
          queueRemoval: { reason: 'checks failed' },
          stack: { number: 3, position: 1, size: 1, baseRefName: 'main' },
        },
      ],
    }
    const { layers } = await shepherdStack('example-org/example-repo#7', '/work')
    expect(layers[0]).toMatchObject({ readyReceipt: true, inMergeQueue: true, queueRemoval: true })
  })
})
