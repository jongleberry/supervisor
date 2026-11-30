import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import { envelope, lines, makeWorld, ORG_ONLY, type WorldOptions } from './helpers/wait.js'

const WAIT = ['wait']
const REPO = 'example-org/example-repo'

function dequeue(id: string, number: number, headSha: string | null = 'old') {
  return envelope({
    id,
    event: 'pull_request',
    action: 'dequeued',
    prs: [number],
    reason: 'CI_FAILURE',
    headSha,
    headRef: null,
    conclusion: null,
    workflow: null,
    runId: null,
    sender: null,
  })
}

async function run(
  events: Array<Record<string, unknown>>,
  live: NonNullable<WorldOptions['live']>,
) {
  const loop = await makeLoop(ORG_ONLY)
  const world = makeWorld({ replies: [{ events }], live })
  const result = await loop.cli(WAIT, world.run, undefined, world.io)
  const reads = () => world.calls.filter((call) => call.args[1]?.startsWith('repos/'))
  return { out: lines(result.stdout).slice(1), reads }
}

const open = (headSha: string) => ({ state: 'open', merged: false, headSha })
const base = { repo: REPO, event: 'pull_request', action: 'dequeued', reason: 'CI_FAILURE' }

describe('supervisor wait: stale dequeue events', () => {
  afterEach(cleanupLoops)

  it('marks a dequeue stale when the pull request merged, closed, or moved on', async () => {
    const { out, reads } = await run([dequeue('a', 1), dequeue('b', 2), dequeue('c', 3)], {
      [`${REPO}#1`]: { state: 'closed', merged: true, headSha: 'old' },
      [`${REPO}#2`]: open('new'),
      [`${REPO}#3`]: { state: 'closed', merged: false, headSha: 'old' },
    })
    const fields = { ...base, headSha: 'old', stale: true }
    expect(out).toEqual([
      { id: 'a', prs: [1], ...fields, prState: 'merged', prHeadSha: 'old' },
      { id: 'b', prs: [2], ...fields, prState: 'open', prHeadSha: 'new' },
      { id: 'c', prs: [3], ...fields, prState: 'closed', prHeadSha: 'old' },
    ])
    expect(reads().map((call) => call.args[1])).toEqual([
      'repos/example-org/example-repo/pulls/1',
      'repos/example-org/example-repo/pulls/2',
      'repos/example-org/example-repo/pulls/3',
    ])
  })

  it('adds the live state without stale when the pull request is open at the same head', async () => {
    const { out } = await run([dequeue('a', 4), dequeue('b', 4, null)], {
      [`${REPO}#4`]: open('old'),
    })
    expect(out).toEqual([
      { id: 'a', prs: [4], ...base, headSha: 'old', prState: 'open', prHeadSha: 'old' },
      { id: 'b', prs: [4], ...base, prState: 'open', prHeadSha: 'old' },
    ])
  })

  it('reports liveError, without marking stale, when the live read is unusable', async () => {
    const events = [5, 6, 7, 8, 9, 10].map((number) => dequeue(`e${number}`, number))
    const { out } = await run(events, {
      [`${REPO}#6`]: 'not json',
      [`${REPO}#7`]: '{"state":"open"}',
      [`${REPO}#8`]: '"text"',
      [`${REPO}#9`]: { headSha: 'old' },
      [`${REPO}#10`]: { state: 'weird', headSha: 'old' },
    })
    expect(out.map((line) => [line.liveError, line.stale])).toEqual(
      [5, 6, 7, 8, 9, 10].map((number) => [`could not read ${REPO}#${number}`, undefined]),
    )
  })

  it('keeps the live-state fields on the event saved to hh-last for crash recovery', async () => {
    const loop = await makeLoop(ORG_ONLY)
    const world = makeWorld({
      replies: [{ events: [dequeue('a', 1), dequeue('b', 2)] }],
      live: { [`${REPO}#1`]: { state: 'closed', merged: true, headSha: 'old' } },
    })
    await loop.cli(WAIT, world.run, undefined, world.io)
    const saved = JSON.parse(await readFile(join(loop.stateDir, 'hh-last.json'), 'utf8'))
    expect(saved.events.map((event: Record<string, unknown>) => event.id)).toEqual(['a', 'b'])
    expect(saved.events[0]).toMatchObject({ stale: true, prState: 'merged', prHeadSha: 'old' })
    expect(saved.events[0].reason).toBe('CI_FAILURE')
    expect(saved.events[1].liveError).toBe(`could not read ${REPO}#2`)
    expect(saved.events[1].stale).toBeUndefined()
  })

  it('reports liveError, without failing the wait, when the live read rejects', async () => {
    const loop = await makeLoop(ORG_ONLY)
    const world = makeWorld({ replies: [{ events: [dequeue('a', 1)] }], live: {} })
    const run: typeof world.run = async (command, args, options) => {
      if (args[1]?.startsWith('repos/')) throw new Error('spawn gh ENOENT')
      return world.run(command, args, options)
    }
    const result = await loop.cli(WAIT, run, undefined, world.io)
    const out = lines(result.stdout).slice(1)
    expect(out[0]!.liveError).toBe(`could not read ${REPO}#1`)
    expect(out[0]!.stale).toBeUndefined()
  })

  it('reports liveError without a read for a repository name that is not a reference', async () => {
    const { out, reads } = await run([{ ...dequeue('a', 11), repo: 'bad repo' }], {})
    expect(out[0]!.liveError).toBe('could not read example-org/bad repo#11')
    expect(reads()).toEqual([])
  })

  it('leaves a dequeue without a pull request number, and other events, unchanged', async () => {
    const none = { ...dequeue('a', 1), prs: [] }
    const missing = { ...dequeue('c', 1), prs: null }
    const closed = { ...dequeue('b', 1), action: 'closed' }
    const { out, reads } = await run([none, missing, closed], {})
    expect(out.map((line) => line.prState)).toEqual([undefined, undefined, undefined])
    expect(reads()).toEqual([])
  })
})
