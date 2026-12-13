import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import { encodeCursor, envelope, lines, makeWorld, mergeEvent, ORG_ONLY } from './helpers/wait.js'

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

describe('final review submissions', () => {
  afterEach(cleanupLoops)

  const approval = {
    event: 'pull_request_review',
    action: 'submitted',
    prs: [6],
    headSha: 'abc',
    sender: { login: 'example-reviewer[bot]', type: 'Bot' },
    payload: { review: { state: 'approved', commit_id: 'abc' } },
  }

  it('waits past another reviewer and matches a human login regardless of case', async () => {
    const loop = await makeLoop({
      ...ORG_ONLY,
      finalReview: { request: ['label'], reviewer: 'example-reviewer' },
    })
    await loop.seed({ escalations: { 'final-review:example-org/example-repo#6@abc': 'requested' } })
    const world = makeWorld({
      replies: [
        { events: [envelope(approval)] },
        {
          events: [
            envelope({
              ...approval,
              id: 'human',
              sender: { login: 'Example-Reviewer', type: 'User' },
            }),
          ],
        },
      ],
    })
    const out = lines((await loop.cli(['wait'], world.run, undefined, world.io)).stdout)
    expect(out).toMatchObject([{ events: 1 }, { id: 'human', resume: 'pr-shepherd' }])
  })

  it('resumes shepherding only for a trusted approval of the requested head, including on replay', async () => {
    const loop = await makeLoop(ORG_ONLY)
    await loop.seed({ escalations: { 'final-review:Example-Org/example-repo#6@abc': 'requested' } })
    const events = [
      {},
      { prs: [7] },
      { sender: { login: 'example-reviewer' } },
      { headSha: 'def' },
      { payload: { review: { state: 'commented', commit_id: 'abc' } } },
      { payload: null },
      { headSha: 'def', payload: { review: { state: 'approved', commit_id: 'def' } } },
    ].map((fields, i) => envelope({ ...approval, ...fields, id: String(i) }))
    const world = makeWorld({ replies: [{ events }] })
    const out = lines((await loop.cli(['wait'], world.run, undefined, world.io)).stdout)
    expect(JSON.parse(world.requests[0]!.filters!)).toContainEqual({
      event: 'pull_request_review',
      action: 'submitted',
    })
    expect(out[1]).toMatchObject({
      repo: 'example-org/example-repo',
      prs: [6],
      headSha: 'abc',
      resume: 'pr-shepherd',
    })
    const saved = JSON.parse(await readFile(`${loop.stateDir}/hh-last.json`, 'utf8'))
    for (const batch of [out.slice(1), saved.events]) {
      expect(batch).toMatchObject([{ id: '0', resume: 'pr-shepherd' }])
    }
  })
})
