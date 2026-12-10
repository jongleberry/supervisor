import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StackLayer } from '../src/state/merge-stack.js'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'
import { readAllEntries, readEntries } from '../src/policylog/store.js'
import { ALLOWED, layer, REPO, sha, STACK, WHO, stackReady } from './helpers/merge-stack.js'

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
      shepherdStatus: stackReady,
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
    ['has unknown queue state', { queueKnown: false }, 'merge-queue state is unknown'],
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

  it('logs the layer, head and reason of an initial hold', async () => {
    reads.push([layer(7, 1), layer(8, 2, { inMergeQueue: true }), layer(9, 3)])
    await run()
    const entries = await readAllEntries(loop.stateDir)
    const entry = entries.find((e) => e.outcome === 'held')
    // Layer 7 passed before layer 8 was held; its entry comes first.
    expect(entries.map((e) => e.pr)).toEqual([`${REPO}#7`, `${REPO}#8`])
    expect(entry).toMatchObject({
      source: 'merge-stack',
      pr: `${REPO}#8`,
      head: layer(8, 2).headRefOid.toLowerCase(),
      outcome: 'held',
      recorded: false,
      readiness: { action: 'hold', ready: false },
    })
    expect(entry).not.toHaveProperty('nextStep')
    expect(entry).not.toHaveProperty('policyAction')
    expect(entry!.hold).toContain('already in the merge queue')
    expect(entry!.readiness.summary).toContain('already in the merge queue')
  })

  it('logs the layer and reason of a hold seen only at the final read', async () => {
    reads.push(STACK(), [layer(7, 1), layer(8, 2), layer(9, 3, { readyReceipt: false })])
    await run()
    const entries = await readAllEntries(loop.stateDir)
    const held = entries.find((e) => e.readiness.action === 'hold')!
    expect(held).toMatchObject({ pr: `${REPO}#9`, recorded: false, outcome: 'held' })
    expect(held.readiness.summary).toContain('no current READY receipt')
    // The passing checks the hold overrules are written first, so the log reads in time order.
    expect(entries.at(-1)).toBe(held)
  })

  it('reads the stack from the configured checkout, else from the working directory', async () => {
    // Inside the loop's own temporary directory, which teardown removes.
    const root = join(dirname(loop.stateDir), 'roots')
    await mkdir(join(root, 'example-repo'), { recursive: true })
    const scoped = await makeLoop({
      scopes: [{ owner: 'example-org', kind: 'org', repos: '*', checkoutRoot: root }],
    })
    const seen: string[] = []
    const read = async (_pull: string, cwd: string) => {
      seen.push(cwd)
      return { repository: REPO, layers: STACK() }
    }
    const args = ['state', 'merge-stack', '--pr', `${REPO}#8`, ...WHO]
    await scoped.cli(args, undefined, undefined, {
      shepherdStack: read,
      shepherdStatus: stackReady,
    })
    await loop.cli(args, undefined, undefined, { shepherdStack: read, shepherdStatus: stackReady })
    expect(seen[0]).toBe(join(root, 'example-repo'))
    expect(seen.at(-1)).toBe(process.cwd())
  })

  it.each([
    [
      'an auto-merge request turned on since the first check',
      { action: 'cancel', log: 'WAIT: auto-merge' },
      'no longer finds it ready',
    ],
    ['a layer with no reason given', { action: 'wait' }, 'its action is wait)'],
    [
      'a layer pr-shepherd read at another head',
      { action: 'cancel', stackReady: true, headSha: 'f'.repeat(40) },
      'not the checked head',
    ],
  ])('refuses %s at the final read, and records nothing', async (_name, answer, message) => {
    reads.push(STACK(), STACK())
    // The per-layer check is mocked, so this is the only status read: the one at the final read.
    const status = async () => answer
    const refused = await loop.cli(
      ['state', 'merge-stack', '--pr', `${REPO}#8`, ...WHO],
      undefined,
      undefined,
      {
        shepherdStatus: status as never,
        shepherdStack: async () => ({ repository: REPO, layers: reads.shift() ?? STACK() }),
      },
    )
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(`${REPO}#7 is held at the final read`)
    expect(refused.stderr).toContain(message)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses when an already-polled layer is pushed while a later layer is polled', async () => {
    let moved = false
    const polled: string[] = []
    // Layer 7 passed its poll; the push lands while layer 8 is being polled.
    const status = async (ref: string) => {
      polled.push(ref)
      if (ref.endsWith('#8')) moved = true
      return stackReady()
    }
    const read = async () => ({
      repository: REPO,
      layers: moved ? [layer(7, 1, { headRefOid: sha('f') }), layer(8, 2), layer(9, 3)] : STACK(),
    })
    const refused = await loop.cli(
      ['state', 'merge-stack', '--pr', `${REPO}#8`, ...WHO],
      undefined,
      undefined,
      { shepherdStatus: status, shepherdStack: read },
    )
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('the stack changed')
    expect(polled).toEqual([`${REPO}#7`, `${REPO}#8`, `${REPO}#9`])
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('keeps holds out of the policy log file an older CLI reads', async () => {
    reads.push([layer(7, 1), layer(8, 2, { inMergeQueue: true }), layer(9, 3)])
    await run()
    // What CLI 0.5.26's text formatter reads from every row of the log: nextStep.action and
    // policyAction. A held row has neither, so it must not be in this file.
    const rows = await readEntries(loop.stateDir)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(typeof row.nextStep?.action).toBe('string')
      expect(typeof row.policyAction).toBe('string')
      expect(row.outcome).not.toBe('held')
    }
    expect((await readAllEntries(loop.stateDir)).some((e) => e.outcome === 'held')).toBe(true)
  })
})
