import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import { encodeCursor, lines, makeWorld, mergeEvent, ORG_ONLY } from './helpers/wait.js'

const cursor = encodeCursor({ v: 1, sk: '1767323000000#0', seen: [] })

async function wait(escalations: unknown, extra: Record<string, unknown> = {}) {
  const loop = await makeLoop(ORG_ONLY)
  await loop.seed({ escalations, hookHarness: { cursor }, ...extra })
  const world = makeWorld({
    replies: [{ events: [mergeEvent('m1', 'example-repo', 6)] }, { events: [], timedOut: true }],
  })
  const out = lines((await loop.cli(['wait'], world.run, undefined, world.io)).stdout)
  return { out, state: await loop.state() }
}

describe('supervisor wait: final-review markers', () => {
  afterEach(cleanupLoops)

  it('keeps a merge quiet when only a marker names it, and removes that marker', async () => {
    const { out, state } = await wait({
      'final-review:Example-Org/Example-Repo#6@abc': '2026-01-01T00:00:00Z',
      'final-review:example-org/example-repo#6@def': '2026-01-02T00:00:00Z',
      'final-review:example-org/example-repo#7@abc': '2026-01-01T00:00:00Z',
      'final-review:example-org/example-repo#66@abc': '2026-01-01T00:00:00Z',
    })
    expect(out).toHaveLength(1)
    expect(out[0]!.quiet.merges).toEqual(['example-org/example-repo#6'])
    expect(Object.keys(state.escalations)).toEqual([
      'final-review:example-org/example-repo#7@abc',
      'final-review:example-org/example-repo#66@abc',
    ])
  })

  it('still tracks a merge that another escalation key names', async () => {
    const { out, state } = await wait({
      'example-org/example-repo#6': {},
      'final-review:example-org/example-repo#6@abc': 'x',
    })
    expect(out[1]).toMatchObject({ id: 'm1', tracked: true })
    expect(Object.keys(state.escalations)).toEqual(['example-org/example-repo#6'])
  })

  it('still tracks a merge that a routed record names', async () => {
    const { out } = await wait(
      { 'final-review:example-org/example-repo#6@abc': 'x' },
      { routed: [{ what: 'example-org/example-repo#6' }] },
    )
    expect(out[1]).toMatchObject({ id: 'm1', tracked: true })
  })

  it('leaves escalations alone when it is not an object', async () => {
    const { out, state } = await wait('none')
    expect(out).toHaveLength(1)
    expect(state.escalations).toBe('none')
  })
})
