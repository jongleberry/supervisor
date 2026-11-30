import { afterEach, describe, expect, it } from 'vitest'
import type { RunProcess } from '../src/state/process.js'
import { cleanupLoops, done, makeLoop } from './helpers/loop.js'

describe('supervisor repos --check', () => {
  afterEach(cleanupLoops)
  const state = (archived: boolean, disabled = false): RunProcess => {
    return async () => done(JSON.stringify({ archived, disabled }))
  }

  it('skips an archived repository, naming it, with exit 1', async () => {
    const loop = await makeLoop()
    const result = await loop.cli(['repos', '--check', 'example-org/old'], state(true))
    expect(result).toMatchObject({ code: 1, stdout: 'example-org/old is archived\n' })
    const json = await loop.cli(['repos', '--check', 'example-org/old', '--json'], state(true))
    expect(JSON.parse(json.stdout)).toEqual({
      repository: 'example-org/old',
      active: false,
      reason: 'example-org/old is archived',
    })
  })

  it('skips a disabled repository too', async () => {
    const result = await (await makeLoop()).cli(['repos', '--check', 'o/r'], state(false, true))
    expect(result).toMatchObject({ code: 1, stdout: 'o/r is disabled\n' })
  })

  it('passes an active repository, reading it live with no config', async () => {
    const loop = await makeLoop()
    delete loop.env.SUPERVISOR_CONFIG
    const seen: string[][] = []
    const run: RunProcess = async (_command, args) => {
      seen.push(args)
      return done(JSON.stringify({ archived: false, disabled: false }))
    }
    const text = await loop.cli(['repos', '--check', 'o/r'], run)
    expect(text).toMatchObject({ code: 0, stdout: 'o/r is active\n' })
    const json = await loop.cli(['repos', '--check', 'o/r', '--json'], run)
    expect(JSON.parse(json.stdout)).toEqual({ repository: 'o/r', active: true, reason: null })
    expect(seen[0]!.slice(0, 2)).toEqual(['api', 'repos/o/r'])
  })
})
