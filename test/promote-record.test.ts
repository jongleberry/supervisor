import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

const REPO = 'example-org/example.js'
const OTHER = 'example-org/other'

describe('supervisor state promote-record', () => {
  afterEach(cleanupLoops)

  it('records each promotion and keeps the cursor an hour behind it', async () => {
    const loop = await makeLoop()
    const first = await loop.cli([
      'state',
      'promote-record',
      REPO,
      '--pr',
      '40',
      '--closed-at',
      '2026-12-10T09:30:00Z',
    ])
    expect(first.code).toBe(0)
    expect(JSON.parse(first.stdout)).toEqual({
      repo: REPO,
      promotedThrough: '2026-12-10T08:30:00Z',
      promotedRecent: { '40': '2026-12-10T09:30:00Z' },
    })
    // Two PRs that closed in the same second are both kept, so neither is promoted twice.
    for (const pr of ['41', '42']) {
      const tied = ['--pr', pr, '--closed-at', '2026-12-10T10:00:00Z']
      expect((await loop.cli(['state', 'promote-record', REPO, ...tied])).code).toBe(0)
    }
    const state = await loop.state()
    expect(state.promotedThrough).toEqual({ [REPO]: '2026-12-10T09:00:00Z' })
    expect(state.promotedRecent).toEqual({
      [REPO]: {
        '40': '2026-12-10T09:30:00Z',
        '41': '2026-12-10T10:00:00Z',
        '42': '2026-12-10T10:00:00Z',
      },
    })
  })

  it('keeps the later close time when records for one PR arrive out of order', async () => {
    const loop = await makeLoop()
    const record = (time: string) => [
      'state',
      'promote-record',
      REPO,
      '--pr',
      '42',
      '--closed-at',
      time,
    ]
    // The successor records the reopened PR's later close first; the stale pass then sends the first.
    expect((await loop.cli(record('2026-12-10T10:30:00Z'))).code).toBe(0)
    expect((await loop.cli(record('2026-12-10T10:00:00Z'))).code).toBe(0)
    expect((await loop.state()).promotedRecent).toEqual({
      [REPO]: { '42': '2026-12-10T10:30:00Z' },
    })
    // In order, the later close replaces the earlier one.
    expect((await loop.cli(record('2026-12-10T10:45:00Z'))).code).toBe(0)
    expect((await loop.state()).promotedRecent).toEqual({
      [REPO]: { '42': '2026-12-10T10:45:00Z' },
    })
  })

  it('never moves the cursor back, and still records a PR from the overlap', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'promote-record', REPO, '--window-end', '2026-12-10T12:00:00Z'])
    // A late-indexed PR from the overlap hour is promoted on the next pass.
    const late = ['--pr', '44', '--closed-at', '2026-12-10T11:15:00Z']
    expect((await loop.cli(['state', 'promote-record', REPO, ...late])).code).toBe(0)
    const state = await loop.state()
    expect(state.promotedThrough).toEqual({ [REPO]: '2026-12-10T11:00:00Z' })
    expect(state.promotedRecent).toEqual({ [REPO]: { '44': '2026-12-10T11:15:00Z' } })
  })

  it('drops the PRs that closed more than an hour before the cursor', async () => {
    const loop = await makeLoop()
    const at = (pr: string, time: string) => [
      'state',
      'promote-record',
      REPO,
      '--pr',
      pr,
      '--closed-at',
      time,
    ]
    await loop.cli(at('1', '2026-12-10T08:00:00Z'))
    await loop.cli(at('2', '2026-12-10T09:00:00Z'))
    await loop.cli([
      'state',
      'promote-record',
      OTHER,
      '--pr',
      '7',
      '--closed-at',
      '2026-12-01T00:00:00Z',
    ])
    // The window ends at 11:00, so the cursor is 10:00 and the floor 09:00: PR 1 goes, PR 2 stays.
    await loop.cli(['state', 'promote-record', REPO, '--window-end', '2026-12-10T11:00:00.000Z'])
    const state = await loop.state()
    expect(state.promotedThrough).toEqual({
      [REPO]: '2026-12-10T10:00:00Z',
      [OTHER]: '2026-11-30T23:00:00Z',
    })
    expect(state.promotedRecent).toEqual({
      [REPO]: { '2': '2026-12-10T09:00:00Z' },
      [OTHER]: { '7': '2026-12-01T00:00:00Z' },
    })
  })

  it('refuses a malformed call and writes nothing', async () => {
    const loop = await makeLoop()
    await loop.seed({ promotedThrough: { [REPO]: '2026-12-10T08:00:00Z' } })
    const calls = [
      [],
      ['example-org'],
      [REPO, OTHER, '--window-end', '2026-12-10T11:00:00Z'],
      [REPO],
      [REPO, '--pr', '40'],
      [REPO, '--closed-at', '2026-12-10T11:00:00Z'],
      [
        REPO,
        '--pr',
        '40',
        '--closed-at',
        '2026-12-10T11:00:00Z',
        '--window-end',
        '2026-12-10T11:00:00Z',
      ],
      [REPO, '--pr', '040', '--closed-at', '2026-12-10T11:00:00Z'],
      [REPO, '--pr', '40', '--closed-at', '2026-12-10T11:00:00+01:00'],
      [REPO, '--window-end', '2026-13-45T00:00:00Z'],
      [REPO, '--window-end', 'soon'],
    ]
    for (const args of calls) {
      const result = await loop.cli(['state', 'promote-record', ...args])
      expect(result.code, args.join(' ')).toBe(2)
    }
    expect(await loop.state()).toEqual({ promotedThrough: { [REPO]: '2026-12-10T08:00:00Z' } })
  })

  it('round-trips the new field through set and show, and refuses a bad entry', async () => {
    const loop = await makeLoop()
    const good = `{"${REPO}": {"40": "2026-12-10T09:30:00Z"}}`
    expect((await loop.cli(['state', 'set', 'promotedRecent', '--json', good])).code).toBe(0)
    const shown = await loop.cli(['state', 'show', 'promotedRecent'])
    expect(JSON.parse(shown.stdout)).toEqual({ [REPO]: { '40': '2026-12-10T09:30:00Z' } })
    for (const bad of [
      `{"${REPO}": {"pr40": "2026-12-10T09:30:00Z"}}`,
      `{"${REPO}": {"40": "yesterday"}}`,
      `{"${REPO}": ["40"]}`,
    ]) {
      expect((await loop.cli(['state', 'set', 'promotedRecent', '--json', bad])).code, bad).toBe(1)
    }
  })
})
