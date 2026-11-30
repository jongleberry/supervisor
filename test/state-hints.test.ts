import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

describe('supervisor state error hints', () => {
  afterEach(cleanupLoops)

  it('suggests the closest subcommand, and nothing for an unrelated word', async () => {
    const loop = await makeLoop()
    const get = await loop.cli(['state', 'get', 'delegations'])
    expect(get.code).toBe(2)
    expect(get.stderr).toContain(
      'supervisor state: unknown subcommand "get"; did you mean "show"?\n',
    )
    const typo = await loop.cli(['state', 'apend'])
    expect(typo.code).toBe(2)
    expect(typo.stderr).toContain('unknown subcommand "apend"; did you mean "append"?\n')
    const unrelated = await loop.cli(['state', 'explode'])
    expect(unrelated.stderr).toContain('unknown subcommand "explode"\nUsage:')
  })

  it('names the command that writes an array field on set and remove', async () => {
    const loop = await makeLoop()
    const route = await loop.cli(['state', 'set', 'routed', 'x', '--json', '{}'])
    expect(route.code).toBe(1)
    expect(route.stderr).toContain(
      'routed is an array, so "set" cannot address a key in it; ' +
        'use "supervisor state route" or "supervisor state annotate-route"',
    )
    const other = await loop.cli(['state', 'remove', 'intake', 'x'])
    expect(other.code).toBe(1)
    expect(other.stderr).toContain('use "supervisor state append"')
    expect((await loop.cli(['state', 'set', 'routed', '--json', '[]'])).code).toBe(0)
    const records = await loop.cli(['state', 'remove', 'mergeRecords', 'x'])
    expect(records.code).toBe(1)
    expect(records.stderr).toBe(
      'supervisor state: mergeRecords is an array, so "remove" cannot address a key in it\n',
    )
    const append = await loop.cli(['state', 'append', 'intake', 'x', '--json', '1'])
    expect(append.stderr).toBe('state.json: intake must be object, got array\n')
  })
})
