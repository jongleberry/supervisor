import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

const REPO = 'example-org/example.js'
const OTHER = 'example-org/other'
const pending = (start: string, end: string) => ({ start, end, id: `${REPO} ${start}..${end}` })
const P1 = pending('2026-01-08', '2026-01-14')
const P2 = pending('2026-01-15', '2026-01-22')

const set = (loop: Loop, value: unknown, ...keys: string[]) =>
  loop.cli(['state', 'set', 'missRateReports', ...keys, '--json', JSON.stringify(value)])
const remove = (loop: Loop, ...keys: string[]) =>
  loop.cli(['state', 'remove', 'missRateReports', ...keys])
const cursor = async (loop: Loop) => ((await loop.state()).missRateReports as never)[REPO]
const seeded = async (entry: unknown, extra: object = {}) => {
  const loop = await makeLoop()
  await loop.seed({ missRateReports: { [REPO]: entry, ...extra } })
  return loop
}

describe('calendar dates in the cursor', () => {
  afterEach(cleanupLoops)

  it('refuses impossible dates in through, start and end, and keeps real ones', async () => {
    const loop = await makeLoop()
    for (const day of [
      '2026-02-30',
      '2026-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-04-31',
      '2026-1-1',
    ]) {
      expect((await set(loop, { through: day }, REPO)).code).toBe(1)
    }
    expect((await set(loop, { pending: pending('2026-02-30', '2026-03-01') }, REPO)).code).toBe(1)
    expect((await set(loop, { pending: pending('2026-02-01', '2026-02-31') }, REPO)).code).toBe(1)
    for (const day of ['0050-01-01', '2026-12-31', '2028-02-29']) {
      expect((await set(loop, { through: day }, REPO)).code).toBe(0)
    }
  })
})

describe('refusing a cursor write that undoes progress', () => {
  afterEach(cleanupLoops)

  it('keeps through moving forward on every set path', async () => {
    const loop = await seeded({ through: '2026-01-07' })
    for (const attempt of [
      set(loop, { through: '2026-01-01' }, REPO),
      set(loop, {}, REPO),
      set(loop, '2026-01-01', REPO, 'through'),
      set(loop, { [REPO]: { through: '2026-01-01' } }),
    ]) {
      const refused = await attempt
      expect(refused.code).toBe(1)
      expect(refused.stderr).toContain('nothing was written')
    }
    expect(await cursor(loop)).toEqual({ through: '2026-01-07' })
    expect((await set(loop, { through: '2026-01-07' }, REPO)).code).toBe(0)
    expect((await set(loop, '2026-01-09', REPO, 'through')).code).toBe(0)
  })

  it('refuses a whole-map write or a remove that erases a saved cursor', async () => {
    const loop = await seeded(
      { through: '2026-01-07', pending: P1 },
      { [OTHER]: { through: '2026-01-01' } },
    )
    expect((await loop.cli(['state', 'set', 'missRateReports', '--json', '{}'])).code).toBe(1)
    expect((await set(loop, { [REPO]: { through: '2026-01-07', pending: P1 } })).code).toBe(1)
    expect((await remove(loop)).code).toBe(1)
    expect((await remove(loop, REPO)).code).toBe(1)
    expect((await remove(loop, OTHER)).code).toBe(1)
    expect((await remove(loop, REPO, 'through')).code).toBe(1)
    expect((await remove(loop, REPO, 'pending')).code).toBe(1)
    expect((await remove(loop, REPO, 'pending', 'id')).code).toBe(1)
    const whole = {
      [REPO]: { through: '2026-01-07', pending: P1 },
      [OTHER]: { through: '2026-01-02' },
    }
    expect(
      (await loop.cli(['state', 'set', 'missRateReports', '--json', JSON.stringify(whole)])).code,
    ).toBe(0)
  })

  it('lets a saved pending period leave only through delivery', async () => {
    const loop = await seeded({ through: '2026-01-07', pending: P1 })
    expect((await set(loop, { through: '2026-01-07' }, REPO)).code).toBe(1)
    expect((await set(loop, { through: '2026-01-07', pending: P2 }, REPO)).code).toBe(1)
    expect((await set(loop, { through: '2026-01-13', pending: P2 }, REPO)).code).toBe(1)
    const moved = { ...P1, end: '2026-01-10' }
    expect((await set(loop, { through: '2026-01-07', pending: moved }, REPO)).code).toBe(1)
    expect((await set(loop, '2026-01-09', REPO, 'pending', 'start')).code).toBe(1)
    expect((await set(loop, { through: '2026-01-07', pending: P1 }, REPO)).code).toBe(0)
    expect(await cursor(loop)).toEqual({ through: '2026-01-07', pending: P1 })
    expect((await set(loop, { through: '2026-01-14' }, REPO)).code).toBe(0)
    expect(await cursor(loop)).toEqual({ through: '2026-01-14' })
  })

  it('refuses a stale write that restores or clears what its successor decided', async () => {
    const loop = await seeded({ through: '2026-01-07', pending: P1 })
    // The successor delivers P1; a superseded sweep then writes its older snapshot back.
    expect((await set(loop, { through: '2026-01-14' }, REPO)).code).toBe(0)
    const restored = await set(loop, { through: '2026-01-14', pending: P1 }, REPO)
    expect(restored.stderr).toContain('was already delivered')
    expect((await set(loop, { through: '2026-01-20', pending: P1 }, REPO)).code).toBe(1)
    // The successor saves the next period before sending it; a stale write cannot clear it.
    expect((await set(loop, { through: '2026-01-14', pending: P2 }, REPO)).code).toBe(0)
    const cleared = await set(loop, { through: '2026-01-14' }, REPO)
    expect(cleared.stderr).toContain(`has pending period ${P2.id} saved`)
    expect(await cursor(loop)).toEqual({ through: '2026-01-14', pending: P2 })
    expect((await set(loop, { through: '2026-01-22' }, REPO)).code).toBe(0)
  })

  it('compares a saved pending period by its fields, not their order', async () => {
    const loop = await seeded(
      { through: '2026-01-07', pending: P1 },
      { [OTHER]: { through: '2026-01-01' } },
    )
    const reordered = { id: P1.id, end: P1.end, start: P1.start }
    const whole = {
      [OTHER]: { through: '2026-01-08' },
      [REPO]: { pending: reordered, through: '2026-01-07' },
    }
    expect(
      (await loop.cli(['state', 'set', 'missRateReports', '--json', JSON.stringify(whole)])).code,
    ).toBe(0)
    const extra = { ...reordered, note: 'x' }
    expect((await set(loop, { through: '2026-01-07', pending: extra }, REPO)).code).toBe(1)
  })

  it('refuses an overlapping first period, however it is written', async () => {
    const loop = await makeLoop()
    expect((await set(loop, { through: '2026-01-14', pending: P1 }, REPO)).code).toBe(1)
    expect((await set(loop, { pending: P1 }, 'x/overlap')).code).toBe(0)
    expect((await set(loop, P1, REPO, 'pending')).code).toBe(0)
    expect((await set(loop, '2026-01-10', REPO, 'through')).code).toBe(1)
    expect((await set(loop, { through: '2026-01-07', pending: P1 }, REPO)).code).toBe(0)
  })

  it('ignores another field, a deeper path into a non-object, and a non-object entry', async () => {
    const loop = await seeded({ through: '2026-01-07' })
    expect((await loop.cli(['state', 'set', 'escalations', '--json', '{}'])).code).toBe(0)
    expect((await loop.cli(['state', 'remove', 'escalations'])).code).toBe(0)
    expect((await set(loop, 1, REPO, 'through', 'deeper')).code).toBe(1)
    expect((await set(loop, 'x', OTHER)).code).toBe(1)
    expect((await set(loop, { through: '2026-01-08' }, REPO)).code).toBe(0)
  })
})
