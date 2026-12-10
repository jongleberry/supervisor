import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

const held = {
  at: '2026-01-06T00:00:00Z',
  source: 'merge-stack',
  pr: 'example-org/example-repo#7',
  head: 'a'.repeat(40),
  outcome: 'held',
  hold: 'its merge-queue state is unknown',
  rules: [],
  classifiers: {},
  clearedHits: [],
  seats: [],
  blockers: [],
  authorOnlyWarnings: [],
  uncoveredFiles: [],
  readiness: { action: 'hold', ready: false, summary: 'its merge-queue state is unknown' },
  recorded: false,
}

describe('supervisor policy log of a held stack layer', () => {
  let loop: Loop
  beforeEach(async () => {
    loop = await makeLoop()
    await mkdir(loop.stateDir, { recursive: true })
    await writeFile(join(loop.stateDir, 'policy-log.jsonl'), `${JSON.stringify(held)}\n`)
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
