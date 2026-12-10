import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW } from './helpers/loop.js'

const LATER = () => new Date(Date.parse(NOW) + 121 * 60_000)
const LATER_AT = LATER()
  .toISOString()
  .replace(/\.\d+Z$/, 'Z')

/** `a` claims, then `b` takes the claim over once `a`'s is past the limit. */
async function takenOver() {
  const loop = await makeLoop()
  await loop.cli(['state', 'sweep-start', '--id', 'a'])
  await loop.cli(['state', 'sweep-start', '--id', 'b', '--phases', 'A'], undefined, LATER)
  return loop
}

describe('releasing the sweep claim checks who holds it', () => {
  afterEach(cleanupLoops)

  it('releases its own claim on sweep-done', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'sweep-start', '--id', 'a'])
    const done = await loop.cli(['state', 'sweep-done', '--id', 'a'])
    expect(done.stdout).toBe(`{"lastSweepAt": "${NOW}"}\n`)
    expect((await loop.state()).sweep).toBeUndefined()
  })

  it('keeps a successor claim, reports it, and still advances lastSweepAt', async () => {
    const loop = await takenOver()
    const done = await loop.cli(['state', 'sweep-done', '--id', 'a'], undefined, LATER)
    expect(done.code).toBe(0)
    expect(done.stdout).toBe(
      `{"lastSweepAt": "${LATER_AT}", "sweepClaim": "taken-over", "heldBy": "b"}\n`,
    )
    const state = await loop.state()
    expect(state.sweep.id).toBe('b')
    expect(state.lastSweepAt).toBe(LATER_AT)
  })

  it('keeps a successor claim for a phase run and advances only its phases', async () => {
    const loop = await takenOver()
    const done = await loop.cli(
      ['state', 'sweep-done', '--id', 'a', '--phases', 'G2'],
      undefined,
      LATER,
    )
    expect(done.stdout).toBe(
      `{"lastPhaseRunAt": {"G2": "${LATER_AT}"}, "sweepClaim": "taken-over", "heldBy": "b"}\n`,
    )
    const state = await loop.state()
    expect(state.sweep.id).toBe('b')
    expect(state.lastPhaseRunAt).toEqual({ G2: LATER_AT })
    expect(state.lastSweepAt).toBeUndefined()
  })

  it('treats an id with no claim held as released', async () => {
    const loop = await makeLoop()
    const done = await loop.cli(['state', 'sweep-done', '--id', 'a'])
    expect(done.stdout).toBe(`{"lastSweepAt": "${NOW}"}\n`)
  })

  it('keeps a claim that records no id', async () => {
    const loop = await makeLoop()
    await loop.seed({ sweep: { startedAt: NOW } })
    const done = await loop.cli(['state', 'sweep-done', '--id', 'a'])
    expect(done.stdout).toContain('"heldBy": null')
  })

  it('without --id still releases the claim, with a warning', async () => {
    const loop = await takenOver()
    const done = await loop.cli(['state', 'sweep-done'], undefined, LATER)
    expect(done.code).toBe(0)
    expect(done.stdout).toContain('"warning": "no --id: released the claim without checking')
    expect((await loop.state()).sweep).toBeUndefined()
    const phased = await loop.cli(['state', 'sweep-done', '--phases', 'A'])
    expect(phased.stdout).toContain('"warning"')
  })

  it('sweep-release frees its own claim and leaves last-run times alone', async () => {
    const loop = await makeLoop()
    await loop.cli(['state', 'sweep-start', '--id', 'a'])
    const released = await loop.cli(['state', 'sweep-release', '--id', 'a'])
    expect(released.stdout).toBe('{"sweep": null}\n')
    const state = await loop.state()
    expect(state.sweep).toBeUndefined()
    expect(state.lastSweepAt).toBeUndefined()
    expect((await loop.cli(['state', 'sweep-release', '--id', 'a'])).code).toBe(0)
  })

  it('sweep-release keeps a successor claim and reports it', async () => {
    const loop = await takenOver()
    const released = await loop.cli(['state', 'sweep-release', '--id', 'a'], undefined, LATER)
    expect(released.code).toBe(0)
    expect(released.stdout).toContain('"sweepClaim": "taken-over", "heldBy": "b"')
    expect((await loop.state()).sweep.id).toBe('b')
  })

  it('sweep-release requires --id', async () => {
    const loop = await makeLoop()
    const refused = await loop.cli(['state', 'sweep-release'])
    expect(refused.code).toBe(2)
    expect(refused.stderr).toContain('--id is required')
  })
})
