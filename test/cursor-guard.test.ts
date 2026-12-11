import { afterEach, describe, expect, it } from 'vitest'
import { refuseCursorRegression } from '../src/state/cursor-guard.js'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

const REPO = 'example-org/example-repo'
const T1 = '"2026-01-01T01:00:00Z"'
const T2 = '"2026-01-01T02:00:00Z"'

describe('promotedThrough only moves forward', () => {
  afterEach(cleanupLoops)

  it('lets a later sweep advance a cursor and refuses an expired sweep moving it back', async () => {
    const loop = await makeLoop()
    expect((await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T1])).code).toBe(0)
    expect((await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T2])).code).toBe(0)
    // The sweep whose claim expired finishes later and tries to record its older position.
    const stale = await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T1])
    expect(stale.code).toBe(1)
    expect(stale.stderr).toContain(
      `promotedThrough.${REPO} is 2026-01-01T02:00:00Z, later than 2026-01-01T01:00:00Z`,
    )
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-01-01T02:00:00Z' })
    // The same position again is not a step back.
    expect((await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T2])).code).toBe(0)
  })

  it('refuses a cursor that is not a UTC timestamp and keeps the saved one', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T1])
    for (const bad of [
      '"soon"',
      '"2026-13-45T00:00:00Z"',
      '"2026-01-03"',
      '"2026-01-03T00:00:00+01:00"',
    ]) {
      const one = await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', bad])
      expect(one.code, bad).toBe(1)
      const map = await loop.cli([
        'state',
        'set',
        'promotedThrough',
        '--json',
        `{"${REPO}": ${bad}}`,
      ])
      expect(map.code, bad).toBe(1)
    }
    expect((await loop.state()).promotedThrough).toEqual({ [REPO]: '2026-01-01T01:00:00Z' })
  })

  it('checks every entry of a whole-map write and leaves other repositories alone', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T2])
    const map = (at: string) => `{"${REPO}": ${at}, "example-org/other": ${T1}}`
    expect((await loop.cli(['state', 'set', 'promotedThrough', '--json', map(T1)])).code).toBe(1)
    expect((await loop.cli(['state', 'set', 'promotedThrough', '--json', map(T2)])).code).toBe(0)
  })

  it('refuses a whole-map write that leaves out a saved repository', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'set', 'promotedThrough', REPO, '--json', T1])
    const other = ['state', 'set', 'promotedThrough', 'example-org/other', '--json', T1]
    expect((await loop.cli(other)).code).toBe(0)
    const partial = await loop.cli([
      'state',
      'set',
      'promotedThrough',
      '--json',
      `{"${REPO}": ${T2}}`,
    ])
    expect(partial.code).toBe(1)
    expect(partial.stderr).toContain(
      'would drop the promotedThrough entry for example-org/other, so nothing was written',
    )
    expect(partial.stderr).toContain('"supervisor state remove promotedThrough example-org/other"')
    expect((await loop.state()).promotedThrough).toEqual({
      [REPO]: '2026-01-01T01:00:00Z',
      'example-org/other': '2026-01-01T01:00:00Z',
    })
    // An explicit removal still works, and a whole-map write that keeps every entry may add one.
    const removed = await loop.cli(['state', 'remove', 'promotedThrough', 'example-org/other'])
    expect(removed.code).toBe(0)
    const added = `{"${REPO}": ${T2}, "example-org/new": ${T1}}`
    expect((await loop.cli(['state', 'set', 'promotedThrough', '--json', added])).code).toBe(0)
  })

  it('ignores other fields, deeper paths, and values that are not timestamps', () => {
    const state = { promotedThrough: { [REPO]: '2026-01-01T02:00:00Z' }, lastSweepAt: 'x' }
    const earlier = '2026-01-01T01:00:00Z'
    expect(() => refuseCursorRegression(state, ['lastSweepAt'], earlier)).not.toThrow()
    expect(() =>
      refuseCursorRegression(state, ['promotedThrough', REPO, 'x'], earlier),
    ).not.toThrow()
    expect(() => refuseCursorRegression(state, ['promotedThrough', REPO], 1)).not.toThrow()
    expect(() => refuseCursorRegression(state, ['promotedThrough', REPO], 'soon')).toThrow(
      'soon is not a timestamp',
    )
    expect(() => refuseCursorRegression(state, ['promotedThrough'], 'not a map')).not.toThrow()
    expect(() => refuseCursorRegression({}, ['promotedThrough', REPO], earlier)).not.toThrow()
    expect(() =>
      refuseCursorRegression({ promotedThrough: 'x' }, ['promotedThrough', REPO], earlier),
    ).not.toThrow()
    expect(() => refuseCursorRegression(state, ['promotedThrough', REPO], earlier)).toThrow(
      'only moves forward',
    )
  })
})
