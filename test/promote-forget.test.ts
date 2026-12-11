import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

const REPO = 'example-org/example.js'

describe('supervisor state promote-record --forget', () => {
  afterEach(cleanupLoops)

  const record = (loop: Awaited<ReturnType<typeof makeLoop>>, repo: string, ...rest: string[]) =>
    loop.cli(['state', 'promote-record', repo, ...rest])

  it('records the child and forgets the parent in one update, keeping the parent reachable', async () => {
    const loop = await makeLoop()
    await record(loop, REPO, '--pr', '44', '--closed-at', '2026-12-10T09:30:00Z')
    const done = await record(
      loop,
      REPO,
      '--pr',
      '45',
      '--closed-at',
      '2026-12-10T11:00:00Z',
      '--forget',
      '44',
    )
    // The child moves the cursor to 10:00, the forgotten parent lowers it to 08:30, and the parent
    // is not pruned before it is promoted again.
    expect(JSON.parse(done.stdout)).toEqual({
      repo: REPO,
      promotedThrough: '2026-12-10T08:30:00Z',
      promotedRecent: { '45': '2026-12-10T11:00:00Z' },
    })
    // Promoting the parent again moves the cursor on and restores its entry.
    await record(loop, REPO, '--pr', '44', '--closed-at', '2026-12-10T09:30:00Z')
    expect((await loop.state()).promotedRecent).toEqual({
      [REPO]: { '44': '2026-12-10T09:30:00Z', '45': '2026-12-10T11:00:00Z' },
    })
  })

  it('keeps an earlier cursor, and ignores a parent that is not recorded', async () => {
    const loop = await makeLoop()
    await loop.seed({
      promotedThrough: { [REPO]: '2026-12-10T08:00:00Z' },
      promotedRecent: { [REPO]: { '44': '2026-12-10T10:00:00Z' } },
    })
    const at = ['--pr', '45', '--closed-at', '2026-12-10T10:30:00Z']
    const missing = await record(loop, REPO, ...at, '--forget', '99')
    expect(JSON.parse(missing.stdout).promotedRecent).toEqual({
      '44': '2026-12-10T10:00:00Z',
      '45': '2026-12-10T10:30:00Z',
    })
    // The cursor moved to 09:30 for the child, then back to 09:00 for the parent.
    await record(loop, REPO, ...at, '--forget', '44')
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T09:00:00Z' })
  })

  it('keeps the cursor when the child already puts it before the parent', async () => {
    const loop = await makeLoop()
    await loop.seed({
      promotedThrough: { [REPO]: '2026-12-10T05:00:00Z' },
      promotedRecent: { [REPO]: { '44': '2026-12-10T10:00:00Z' } },
    })
    const at = ['--pr', '45', '--closed-at', '2026-12-10T09:30:00Z', '--forget', '44']
    await record(loop, REPO, ...at)
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T08:30:00Z' })
  })

  it('forgets a grandparent through a parent recorded with --forget, one level at a time', async () => {
    const loop = await makeLoop()
    await record(loop, REPO, '--pr', '43', '--closed-at', '2026-12-10T08:00:00Z')
    await record(loop, REPO, '--pr', '44', '--closed-at', '2026-12-10T09:30:00Z')
    await record(loop, REPO, '--pr', '45', '--closed-at', '2026-12-10T11:00:00Z', '--forget', '44')
    // The parent comes back with its own record, naming the grandparent it merged into.
    await record(loop, REPO, '--pr', '44', '--closed-at', '2026-12-10T09:30:00Z', '--forget', '43')
    const state = await loop.state()
    expect(state.promotedThrough).toEqual({ [REPO]: '2026-12-10T07:00:00Z' })
    expect(state.promotedRecent).toEqual({
      [REPO]: { '44': '2026-12-10T09:30:00Z', '45': '2026-12-10T11:00:00Z' },
    })
  })

  it('records a re-promoted ancestor with --keep-cursor without passing older PRs', async () => {
    const loop = await makeLoop()
    await loop.seed({
      promotedThrough: { [REPO]: '2026-12-10T06:00:00Z' },
      promotedRecent: { [REPO]: { '43': '2026-12-10T12:00:00Z' } },
    })
    const ancestor = ['--pr', '43', '--closed-at', '2026-12-10T12:00:00Z']
    await record(loop, REPO, ...ancestor, '--keep-cursor')
    const state = await loop.state()
    expect(state.promotedThrough).toEqual({ [REPO]: '2026-12-10T06:00:00Z' })
    expect(state.promotedRecent).toEqual({ [REPO]: { '43': '2026-12-10T12:00:00Z' } })
    // Without it the same record carries the cursor to an hour before the ancestor.
    await record(loop, REPO, ...ancestor)
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T11:00:00Z' })
  })

  it('still forgets the next ancestor with --keep-cursor, lowering the cursor', async () => {
    const loop = await makeLoop()
    await loop.seed({
      promotedThrough: { [REPO]: '2026-12-10T10:00:00Z' },
      promotedRecent: { [REPO]: { '43': '2026-12-10T08:00:00Z' } },
    })
    await record(
      loop,
      REPO,
      '--pr',
      '44',
      '--closed-at',
      '2026-12-10T09:30:00Z',
      '--forget',
      '43',
      '--keep-cursor',
    )
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T07:00:00Z' })
  })

  it('moves an unset cursor even with --keep-cursor, and refuses it without a promotion', async () => {
    const loop = await makeLoop()
    await record(loop, REPO, '--pr', '44', '--closed-at', '2026-12-10T12:00:00Z', '--keep-cursor')
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T11:00:00Z' })
    const bare = await record(loop, REPO, '--window-end', '2026-12-10T12:00:00Z', '--keep-cursor')
    expect(bare.code).toBe(2)
  })

  it('refuses --forget with a bad number or without a promotion', async () => {
    const loop = await makeLoop()
    const at = ['--pr', '4', '--closed-at', '2026-12-10T11:00:00Z']
    for (const args of [
      [...at, '--forget', '0'],
      [...at, '--forget', 'x'],
      ['--forget', '4'],
      ['--window-end', '2026-12-10T11:00:00Z', '--forget', '4'],
    ]) {
      expect((await record(loop, REPO, ...args)).code).toBe(2)
    }
  })
})
