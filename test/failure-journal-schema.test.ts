import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { STATE_HELP } from '../src/cli/state-help.js'
import { validateConfigData } from '../src/cli/config-validate.js'
import { FIELDS } from '../src/state/schema.js'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

const exampleConfigPath = fileURLToPath(new URL('../examples/config.example.json', import.meta.url))
const example = () => JSON.parse(readFileSync(exampleConfigPath, 'utf8')) as Record<string, unknown>
const AT = '2026-01-01T00:00:00Z'

describe('failureJournal config', () => {
  it('accepts the required keys alone and every documented key', () => {
    const minimal = { classifier: '~/rules/classifier.json', localHost: 'laptop' }
    expect(validateConfigData({ ...example(), failureJournal: minimal })).toEqual({ valid: true })
    const full = {
      ...minimal,
      hosts: ['desktop'],
      checkpoint: '~/.cache/failures.state',
      groupCap: 0,
      minSessions: 1,
    }
    expect(validateConfigData({ ...example(), failureJournal: full })).toEqual({ valid: true })
  })

  it('rejects a missing classifier, a repeated host, and unknown keys', () => {
    const check = (value: unknown) => validateConfigData({ ...example(), failureJournal: value })
    expect(check({ localHost: 'laptop' }).valid).toBe(false)
    expect(check({ classifier: 'c', localHost: 'l', hosts: ['a', 'a'] }).valid).toBe(false)
    expect(check({ classifier: 'c', localHost: 'l', minSessions: 0 }).valid).toBe(false)
    expect(check({ classifier: 'c', localHost: 'l', surprise: 1 }).valid).toBe(false)
  })
})

describe('failureJournal state', () => {
  afterEach(cleanupLoops)

  const setGroup = (loop: Loop, key: string, value: unknown) =>
    loop.cli(['state', 'set', 'failureJournal', key, '--json', JSON.stringify(value)])

  it('records a handled group under a key that holds spaces, colons and a pipe', async () => {
    const loop = await makeLoop()
    const key = 'mcp__tools__pr_create | policy rejected the pull request:'
    const value = { outcome: 'journaled', at: AT }
    expect((await setGroup(loop, key, value)).code).toBe(0)
    const shell = { outcome: 'plain', at: AT, errors: ['FAIL # tests'] }
    expect((await setGroup(loop, 'vitest', shell)).code).toBe(0)
    const unclear = { outcome: 'unclear', at: AT, triedAt: AT }
    expect((await setGroup(loop, 'oxlint', unclear)).code).toBe(0)
    expect((await loop.state()).failureJournal).toEqual({
      [key]: value,
      vitest: shell,
      oxlint: unclear,
    })
  })

  it('refuses an unknown outcome or a time that is not UTC', async () => {
    const loop = await makeLoop()
    expect((await setGroup(loop, 'vitest', { outcome: 'skipped', at: AT })).code).toBe(1)
    expect((await setGroup(loop, 'vitest', { outcome: 'plain', at: '2026-01-01' })).code).toBe(1)
    expect(
      (await setGroup(loop, 'vitest', { outcome: 'unclear', at: AT, triedAt: 'now' })).code,
    ).toBe(1)
    await expect(loop.state()).rejects.toThrow('ENOENT')
  })

  it('lists every state field in the help text', () => {
    for (const name of Object.keys(FIELDS)) {
      expect(STATE_HELP).toContain(name)
    }
  })
})
