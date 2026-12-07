import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW } from './helpers/loop.js'
import { encodeCursor, lines, makeWorld, mergeEvent, ORG_ONLY } from './helpers/wait.js'

const cursor = encodeCursor({ v: 1, sk: '1767323000000#0', seen: [] })
const OLD = '2025-12-01T00:00:00Z'
const RECENT = '2026-01-01T00:00:00Z'

async function wait(routed: unknown) {
  const loop = await makeLoop(ORG_ONLY)
  await loop.seed({ routed, hookHarness: { cursor } })
  const world = makeWorld({
    replies: [{ events: [mergeEvent('m1', 'example-repo', 6)] }, { events: [], timedOut: true }],
  })
  return lines((await loop.cli(['wait'], world.run, undefined, world.io)).stdout)
}

describe('routed records marked done', () => {
  afterEach(cleanupLoops)

  it('sets doneAt with or without a note', async () => {
    const loop = await makeLoop()
    await loop.seed({ routed: [{ what: 'fix a' }, { what: 'fix b' }] })
    await loop.cli(['state', 'annotate-route', '--match', 'fix a', '--done'])
    await loop.cli(['state', 'annotate-route', '--match', 'fix b', '--done', '--note', 'merged'])
    expect((await loop.state()).routed).toEqual([
      { what: 'fix a', doneAt: NOW },
      { what: 'fix b', note: 'merged', doneAt: NOW },
    ])
  })

  it('marks the open route when a done one has the same description', async () => {
    const loop = await makeLoop()
    await loop.seed({ routed: [{ what: 'fix a', doneAt: RECENT }, { what: 'fix a' }] })
    await loop.cli(['state', 'annotate-route', '--match', 'fix a', '--done'])
    expect((await loop.state()).routed).toEqual([
      { what: 'fix a', doneAt: RECENT },
      { what: 'fix a', doneAt: NOW },
    ])
  })

  it('still requires --note without --done', async () => {
    const loop = await makeLoop()
    await loop.seed({ routed: [{ what: 'fix a' }] })
    const refused = await loop.cli(['state', 'annotate-route', '--match', 'fix a'])
    expect(refused.stderr).toContain('--note is required')
    expect((await loop.state()).routed).toEqual([{ what: 'fix a' }])
  })

  it('keeps a merge quiet when only a done record names it', async () => {
    const out = await wait([{ what: 'example-org/example-repo#6', doneAt: RECENT }])
    expect(out).toHaveLength(1)
    expect(out[0]!.quiet.merges).toEqual(['example-org/example-repo#6'])
  })

  it('still tracks a merge that an open record names', async () => {
    const out = await wait([
      { what: 'example-org/example-repo#6', doneAt: RECENT },
      { what: 'example-org/example-repo#6' },
    ])
    expect(out[1]).toMatchObject({ id: 'm1', tracked: true })
  })

  it('drops done records older than seven days when annotate-route writes', async () => {
    const loop = await makeLoop()
    await loop.seed({
      routed: [
        { what: 'old', doneAt: OLD },
        { what: 'recent', doneAt: RECENT },
        { what: 'open', at: OLD },
        { what: 'bad', doneAt: 5 },
        'junk',
        { what: 'target' },
      ],
    })
    await loop.cli(['state', 'annotate-route', '--match', 'target', '--note', 'n'])
    const kept = (await loop.state()).routed.map((entry: { what?: string }) => entry.what)
    expect(kept).toEqual(['recent', 'open', 'bad', undefined, 'target'])
  })

  it('drops them when route writes', async () => {
    const loop = await makeLoop()
    await loop.seed({ routed: [{ what: 'old', doneAt: OLD }] })
    await loop.cli(['state', 'route', '--what', 'new', '--to', 'worker'])
    expect((await loop.state()).routed).toEqual([{ what: 'new', to: 'worker', at: NOW }])
  })
})
