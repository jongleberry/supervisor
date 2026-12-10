import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { logHold, warnOnStderr } from '../src/policylog/store.js'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

describe('supervisor policy log of a held stack layer', () => {
  let loop: Loop
  beforeEach(async () => {
    loop = await makeLoop()
    // Seed through the production writer, so the hold lands where merge-stack puts it.
    const at = '2026-01-06T00:00:00Z'
    const reason = 'its merge-queue state is unknown'
    await logHold(
      loop.stateDir,
      'example-org/example-repo#7',
      'a'.repeat(40),
      at,
      reason,
      warnOnStderr,
    )
  })
  afterEach(cleanupLoops)

  it('filters a stack hold by the held outcome, not as a policy outcome', async () => {
    const some = await loop.cli(['policy', 'log', '--json', '--outcome', 'held'])
    expect(JSON.parse(some.stdout)).toHaveLength(1)
    const none = await loop.cli(['policy', 'log', '--json', '--outcome', 'blocked'])
    expect(JSON.parse(none.stdout)).toEqual([])
  })

  it('prints it as a stack readiness hold, with no next step', async () => {
    const text = await loop.cli(['policy', 'log', '--outcome', 'held'])
    expect(text.stdout).toContain('held by a stack readiness check (not a policy decision)')
    expect(text.stdout).toContain('its merge-queue state is unknown')
    expect(text.stdout).not.toContain('next step')
  })
})
