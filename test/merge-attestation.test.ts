import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config/index.js'
import { recordMerge, recordStackMerge, type MergeContext } from '../src/merge/index.js'
import { cleanupLoops } from './helpers/loop.js'
import { policyLoop, PR } from './helpers/merge-record.js'
import { HEAD } from './helpers/pull.js'

/** A context whose every outside read is a spy, so a test can show that none was made. */
async function context() {
  const loop = await policyLoop()
  const outside = vi.fn(async () => {
    throw new Error('read something outside')
  })
  const { env } = loop
  const ctx: MergeContext = {
    dir: loop.stateDir,
    loaded: await loadConfig(env, loop.stateDir),
    run: outside,
    env,
    shepherdStatus: outside,
    shepherdStack: outside,
    now: () => '2026-01-01T00:00:00Z',
  }
  return { loop, outside, ctx }
}

describe('the attestations of a merge record', () => {
  afterEach(cleanupLoops)

  it.each([
    ['review', '--review must not be empty'],
    ['alwaysHuman', '--always-human must not be empty'],
  ])('recordMerge refuses a blank %s before it reads anything', async (field, message) => {
    const { loop, outside, ctx } = await context()
    const request = { pr: PR, head: HEAD, review: 'approved', alwaysHuman: 'clear', [field]: ' \n' }
    await expect(recordMerge(request, ctx)).rejects.toThrow(message)
    expect(outside).not.toHaveBeenCalled()
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('recordStackMerge refuses a blank alwaysHuman before it reads anything', async () => {
    const { loop, outside, ctx } = await context()
    const refused = recordStackMerge({ pr: PR, alwaysHuman: '' }, ctx)
    await expect(refused).rejects.toThrow('--always-human must not be empty')
    expect(outside).not.toHaveBeenCalled()
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
