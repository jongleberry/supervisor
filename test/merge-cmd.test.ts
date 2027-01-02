import { afterEach, describe, expect, it } from 'vitest'
import { listMergeRecords } from '../src/merge/index.js'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import { docs, policyLoop, PR, record, WHO } from './helpers/merge-record.js'
import { fakeGh, HEAD } from './helpers/pull.js'

describe('supervisor merge', () => {
  afterEach(cleanupLoops)

  it('prints its help, on stderr with exit 2 when no subcommand is given', async () => {
    const loop = await makeLoop()
    const help = await loop.cli(['merge', '--help'])
    expect(help).toMatchObject({ code: 0, stderr: '' })
    expect(help.stdout).toMatch(/^Usage: supervisor merge /)
    expect(await loop.cli(['merge', 'stack', '-h'])).toEqual(help)
    expect(await loop.cli(['merge'])).toEqual({ code: 2, stdout: '', stderr: help.stdout })
  })

  it('rejects a subcommand it does not have', async () => {
    const loop = await makeLoop()
    const unknown = await loop.cli(['merge', 'constructor'])
    expect(unknown).toMatchObject({ code: 2, stdout: '' })
    expect(unknown.stderr).toContain('supervisor merge: unknown subcommand "constructor"\nUsage:')
  })

  it('records the same under the older state name, which both listings then print', async () => {
    const renamed = await policyLoop()
    const older = await policyLoop()
    const made = await record(renamed, docs())
    const gh = docs()
    const args = ['state', 'merge-record', '--pr', PR, '--head', HEAD, ...WHO]
    const old = await older.cli(args, fakeGh(gh).run, undefined, {
      shepherdStatus: async () => gh.shepherd as never,
    })
    expect(made).toMatchObject({ code: 0, stderr: '' })
    expect(old).toEqual({ code: 0, stdout: made.stdout, stderr: '' })
    const listed = await older.cli(['merge', 'records'])
    expect(listed.stdout).toBe(made.stdout)
    expect(await older.cli(['state', 'merge-records'])).toEqual(listed)
    expect(await listMergeRecords(older.stateDir)).toEqual([JSON.parse(made.stdout)])
  })

  it('reaches the stack merge and the help under the older names', async () => {
    const loop = await makeLoop()
    const stack = await loop.cli(['state', 'merge-stack'])
    expect(stack).toMatchObject({ code: 2, stdout: '' })
    expect(stack.stderr).toContain('supervisor merge: --pr is required')
    const help = await loop.cli(['state', 'merge-stack', '--help'])
    expect(help).toEqual(await loop.cli(['merge', '--help']))
  })
})
