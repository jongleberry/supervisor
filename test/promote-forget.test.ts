import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

const REPO = 'example-org/example.js'
const OTHER = 'example-org/other'

describe('supervisor state promote-record --forget', () => {
  afterEach(cleanupLoops)

  it('forgets a promoted PR so the next pass promotes it again, and reaches it', async () => {
    const loop = await makeLoop()
    const at = (pr: string, time: string) =>
      loop.cli(['state', 'promote-record', REPO, '--pr', pr, '--closed-at', time])
    await at('44', '2026-12-10T09:30:00Z')
    await at('45', '2026-12-10T11:00:00Z')
    const forgot = await loop.cli(['state', 'promote-record', REPO, '--forget', '44'])
    expect(JSON.parse(forgot.stdout)).toEqual({
      repo: REPO,
      promotedThrough: '2026-12-10T08:30:00Z',
      promotedRecent: { '45': '2026-12-10T11:00:00Z' },
    })
    expect((await loop.state()).promotedRecent).toEqual({
      [REPO]: { '45': '2026-12-10T11:00:00Z' },
    })
    // Recording it again restores the entry; the lowered cursor stays until a later record moves it.
    await at('44', '2026-12-10T09:30:00Z')
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T08:30:00Z' })
  })

  it('keeps an earlier cursor when forgetting, and ignores a PR that is not recorded', async () => {
    const loop = await makeLoop()
    await loop.seed({
      promotedThrough: { [REPO]: '2026-12-10T08:00:00Z' },
      promotedRecent: { [REPO]: { '44': '2026-12-10T10:00:00Z' } },
    })
    const forget = (pr: string) => loop.cli(['state', 'promote-record', REPO, '--forget', pr])
    const missing = await forget('99')
    expect(JSON.parse(missing.stdout).promotedRecent).toEqual({ '44': '2026-12-10T10:00:00Z' })
    expect((await forget('44')).code).toBe(0)
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-12-10T08:00:00Z' })
    // A repository with nothing recorded has no cursor to report.
    const none = await loop.cli(['state', 'promote-record', OTHER, '--forget', '1'])
    expect(JSON.parse(none.stdout)).toEqual({
      repo: OTHER,
      promotedThrough: null,
      promotedRecent: {},
    })
  })

  it('records the forgotten PR of a repository whose cursor is missing', async () => {
    const loop = await makeLoop()
    await loop.seed({ promotedRecent: { [REPO]: { '44': '2026-12-10T10:00:00Z' } } })
    const result = await loop.cli(['state', 'promote-record', REPO, '--forget', '44'])
    expect(JSON.parse(result.stdout)).toEqual({
      repo: REPO,
      promotedThrough: null,
      promotedRecent: {},
    })
  })

  it('refuses --forget with a bad number or another flag', async () => {
    const loop = await makeLoop()
    for (const args of [
      ['--forget', '0'],
      ['--forget', 'x'],
      ['--forget', '4', '--pr', '4', '--closed-at', '2026-12-10T11:00:00Z'],
    ]) {
      expect((await loop.cli(['state', 'promote-record', REPO, ...args])).code).toBe(2)
    }
  })
})
