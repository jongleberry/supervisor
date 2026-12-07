import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import { makeWorld, ORG_ONLY } from './helpers/wait.js'

async function intervalsFor(value: string | undefined) {
  const loop = await makeLoop(ORG_ONLY)
  if (value !== undefined) loop.env.SUPERVISOR_WAIT_INTERVAL = value
  const world = makeWorld({ replies: [{ events: [], timedOut: true }] })
  const slept: number[] = []
  const sleep = async (ms: number, signal: AbortSignal): Promise<void> => {
    slept.push(ms)
    await world.io.sleep?.(ms, signal)
  }
  const result = await loop.cli(['wait'], world.run, undefined, { ...world.io, sleep })
  return { result, slept, world }
}

describe('supervisor wait: SUPERVISOR_WAIT_INTERVAL', () => {
  afterEach(cleanupLoops)

  it('polls every 15 seconds when unset or empty', async () => {
    for (const value of [undefined, '']) {
      const { result, slept } = await intervalsFor(value)
      expect(result.code).toBe(0)
      expect(slept).toEqual([15_000])
    }
  })

  it('accepts durations and bare seconds', async () => {
    for (const [value, ms] of [
      ['2m', 120_000],
      ['90s', 90_000],
      ['30', 30_000],
      ['30d', 2_147_483_647],
    ] as const) {
      const { result, slept } = await intervalsFor(value)
      expect(result.code).toBe(0)
      expect(slept).toEqual([ms])
    }
  })

  it('fails the wait for an invalid or zero interval, naming the variable', async () => {
    for (const value of ['soon', '0', '0s', '-5', '1.5m']) {
      const { result, slept, world } = await intervalsFor(value)
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(
        `supervisor wait: SUPERVISOR_WAIT_INTERVAL '${value}' must be a positive duration such as 90s, 2m, or 1h`,
      )
      expect(slept).toEqual([])
      expect(world.requests).toEqual([])
    }
  })
})
