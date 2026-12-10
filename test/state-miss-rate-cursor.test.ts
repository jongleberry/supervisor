import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

const REPO = 'example-org/example.js'
const pending = (start: string, end: string) => ({ start, end, id: `${REPO} ${start}..${end}` })
const P1 = pending('2026-01-08', '2026-01-14')

const set = (loop: Loop, value: unknown, ...keys: string[]) =>
  loop.cli(['state', 'set', 'missRateReports', ...keys, '--json', JSON.stringify(value)])
const cursor = async (loop: Loop) => ((await loop.state()).missRateReports as never)[REPO]

describe('delivering a pending period', () => {
  afterEach(cleanupLoops)

  it('accepts only a through that equals the saved end', async () => {
    const loop = await makeLoop()
    await loop.seed({ missRateReports: { [REPO]: { through: '2026-01-07', pending: P1 } } })
    for (const day of ['2026-01-10', '2026-01-13', '2026-01-15', '2026-01-21']) {
      for (const attempt of [
        set(loop, { through: day }, REPO),
        set(loop, { through: day, pending: P1 }, REPO),
      ]) {
        expect((await attempt).code).toBe(1)
      }
    }
    expect(await cursor(loop)).toEqual({ through: '2026-01-07', pending: P1 })
    expect((await set(loop, { through: '2026-01-14' }, REPO)).code).toBe(0)
    expect(await cursor(loop)).toEqual({ through: '2026-01-14' })
  })
})

describe('what the schema cannot say', () => {
  afterEach(cleanupLoops)

  it('refuses a pending period that ends before it starts', async () => {
    const loop = await makeLoop()
    const backwards = pending('2026-01-08', '2026-01-06')
    const result = await set(loop, { through: '2026-01-07', pending: backwards }, REPO)
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('ends before it starts')
    const oneDay = pending('2026-01-08', '2026-01-08')
    expect((await set(loop, { through: '2026-01-07', pending: oneDay }, REPO)).code).toBe(0)
  })

  it('refuses a repository key that is not lowercase', async () => {
    const loop = await makeLoop()
    const mixed = 'Example-Org/Example.js'
    for (const attempt of [
      set(loop, { through: '2026-01-07' }, mixed),
      set(loop, { [mixed]: { through: '2026-01-07' } }),
    ]) {
      const result = await attempt
      expect(result.code).toBe(1)
      expect(result.stderr).toContain('not lowercase')
    }
    expect((await set(loop, { through: '2026-01-07' }, REPO)).code).toBe(0)
  })
})
