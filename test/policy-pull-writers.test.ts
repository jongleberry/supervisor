import { describe, expect, it } from 'vitest'
import { discoverPolicies } from '../src/policy/discover.js'
import { teamsNamed, writersNamed } from '../src/policy/facts-teams.js'
import { collectWriters } from '../src/policy/facts-writers.js'
import { accountMatchesList } from '../src/policy/people.js'
import { check, commit, DEV, fixture, policyDir, REPO, review } from './helpers/pull.js'

const dir = policyDir('pull-writers')
const permission = (login: string, level: string, type = 'User') => ({
  permission: level,
  user: { login, type },
})
const WRITER = permission('dev-one', 'write')
const readsOf = (calls: string[][]) => calls.filter((args) => args[1]?.includes('/collaborators/'))

describe('writers in a people list', () => {
  it('matches a non-bot writer and supports exclusion', () => {
    const facts = { writers: ['dev-one', 'bot:app'] }
    expect(accountMatchesList('dev-one', ['writers'], facts)).toBe(true)
    expect(accountMatchesList('dev-one', ['humans', '!writers'], facts)).toBe(false)
    expect(accountMatchesList('other', ['writers'], facts)).toBe(false)
    expect(accountMatchesList('other', ['humans', '!writers'], facts)).toBe(true)
    expect(accountMatchesList('bot:app', ['writers'], facts)).toBe(false)
    expect(accountMatchesList('dev-one', ['writers'], {})).toBe(false)
  })

  it('is collected only when a policy names writers', async () => {
    const policies = await discoverPolicies(dir)
    expect(writersNamed(policies)).toBe(true)
    expect(teamsNamed(policies)).toEqual([])
    expect(writersNamed(await discoverPolicies(policyDir('pull-teams')))).toBe(false)

    const named = await check(fixture({ permissions: { 'dev-one': WRITER } }), [
      '--dir',
      dir,
      '--print-input',
    ])
    expect(JSON.parse(named.stdout).facts.writers).toEqual(['dev-one'])
    expect(readsOf(named.calls).map((args) => args[1])).toEqual([
      `repos/${REPO}/collaborators/dev-one/permission`,
    ])

    const teams = {
      'example-org/contractors': [],
      'example-org/core': [],
      'example-org/security': [],
    }
    const unnamed = await check(fixture({ teams }), [
      '--dir',
      policyDir('pull-teams'),
      '--print-input',
    ])
    expect(JSON.parse(unnamed.stdout).facts.writers).toBeUndefined()
    expect(readsOf(unnamed.calls)).toEqual([])
  })

  it('reads only the opener, authors and approvers, never a bot, once each', async () => {
    const gh = fixture({
      commits: [commit(DEV), commit({ login: 'dependabot[bot]', type: 'Bot' }), commit(DEV)],
      reviews: [review({ login: 'lead', type: 'User' }, 'APPROVED')],
      permissions: { 'dev-one': WRITER, lead: permission('lead', 'admin') },
    })
    const result = await check(gh, ['--dir', dir, '--print-input'])
    expect(JSON.parse(result.stdout).facts.writers).toEqual(['dev-one', 'lead'])
    expect(readsOf(result.calls).map((args) => args[1])).toEqual([
      `repos/${REPO}/collaborators/dev-one/permission`,
      `repos/${REPO}/collaborators/lead/permission`,
    ])
  })

  it('counts a 404 and a read-only permission as not a writer', async () => {
    const gh = fixture({
      reviews: [review({ login: 'lead', type: 'User' }, 'APPROVED')],
      permissions: { lead: permission('lead', 'read') },
      raw: { 'collaborators/dev-one': 1 },
    })
    const result = await check(gh, ['--dir', dir, '--print-input'])
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout).facts.writers).toEqual([])
  })

  it('fails closed, exit 2, when a permission cannot be read', async () => {
    const garbled = await check(fixture({ raw: { 'collaborators/dev-one': 'nope' } }), [
      '--dir',
      dir,
    ])
    expect(garbled.code).toBe(2)
    expect(garbled.stdout).toBe('')
    expect(garbled.stderr).toContain("Could not read dev-one's permission")

    const failing = async () => ({ code: 1, stdout: '', stderr: 'HTTP 500' })
    await expect(collectWriters(failing, REPO, ['dev-one'])).rejects.toThrow('HTTP 500')
  })

  it('skips bot accounts when collecting', async () => {
    const run = async () => {
      throw new Error('must not run')
    }
    expect(await collectWriters(run, REPO, ['bot:dependabot'])).toEqual([])
  })
})
