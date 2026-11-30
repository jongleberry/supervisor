import { afterEach, describe, expect, it } from 'vitest'
import type { RunProcess } from '../src/state/process.js'
import { cleanupLoops, done, makeLoop, type Loop } from './helpers/loop.js'
import { fake, GOOD } from './helpers/preflight.js'

const SCOPES = [
  {
    owner: 'example-org',
    kind: 'org',
    repos: '*',
    excludeForks: true,
    excludedRepos: ['skipped'],
    mode: 'enforce',
  },
  { owner: 'example-user', kind: 'user', repos: ['mine', 'secret'], mode: 'report' },
]

const ORG_LISTING = 'zeta\tfalse\nforked\ttrue\nskipped\tfalse\nalpha\tfalse\n'
const USER_LISTING = 'mine\tfalse\nsecret\tfalse\nother\tfalse\n'

/** Answers each `gh api` read the way GitHub does, and records the calls. */
function world(login = 'example-user') {
  const seen: string[][] = []
  const run: RunProcess = async (_command, args) => {
    seen.push(args)
    if (args[1] === 'user') return done(`${login}\n`)
    const endpoint = args[2]!
    if (endpoint.startsWith('orgs/')) return done(ORG_LISTING)
    if (endpoint.startsWith('user/repos')) return done(USER_LISTING)
    return done('mine\tfalse\n')
  }
  return { run, seen }
}

const names = (stdout: string) => stdout.split('\n').filter(Boolean)

describe('supervisor repos', () => {
  afterEach(cleanupLoops)
  const loopOf = async (): Promise<Loop> => await makeLoop({ scopes: SCOPES })

  it('lists the selected repositories, with the signed-in user private ones', async () => {
    const { run, seen } = world()
    const result = await (await loopOf()).cli(['repos'], run)
    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(names(result.stdout)).toEqual([
      'example-org/alpha',
      'example-org/zeta',
      'example-user/mine',
      'example-user/secret',
    ])
    expect(seen.map((args) => args[2])).toContain('user/repos?affiliation=owner&per_page=100')
  })

  it('prints each scope with its configuration and what it selects as JSON', async () => {
    const result = await (await loopOf()).cli(['repos', '--json'], world().run)
    expect(JSON.parse(result.stdout)).toEqual({
      repositories: [
        'example-org/alpha',
        'example-org/zeta',
        'example-user/mine',
        'example-user/secret',
      ],
      scopes: [
        {
          owner: 'example-org',
          kind: 'org',
          mode: 'enforce',
          repos: '*',
          excludeForks: true,
          excludedRepos: ['skipped'],
          selected: ['alpha', 'zeta'],
        },
        {
          owner: 'example-user',
          kind: 'user',
          mode: 'report',
          repos: ['mine', 'secret'],
          excludeForks: false,
          excludedRepos: [],
          selected: ['mine', 'secret'],
        },
      ],
    })
  })

  it('lists only public repositories for a user scope that is not the signed-in user', async () => {
    const { run, seen } = world('someone-else')
    const result = await (await loopOf()).cli(['repos', '--owner', 'example-user'], run)
    expect(names(result.stdout)).toEqual(['example-user/mine'])
    expect(seen.map((args) => args[2])).toContain('users/example-user/repos?per_page=100')
  })

  it('narrows to one owner and rejects an owner no scope has', async () => {
    const loop = await loopOf()
    const one = await loop.cli(['repos', '--owner', 'example-org'], world().run)
    expect(names(one.stdout)).toEqual(['example-org/alpha', 'example-org/zeta'])
    const cased = await loop.cli(['repos', '--owner', 'Example-ORG'], world().run)
    expect(names(cased.stdout)).toEqual(['example-org/alpha', 'example-org/zeta'])
    const none = await loop.cli(['repos', '--owner', 'nobody'], world().run)
    expect(none).toMatchObject({ code: 1, stdout: '' })
    expect(none.stderr).toContain('no scope has owner nobody')
  })

  it('returns the list preflight checks labels for', async () => {
    const loop = await loopOf()
    const graphql: string[][] = []
    const replies = {
      ...GOOD,
      ghRepos: (args: string[]) => done(args[2]!.startsWith('orgs/') ? ORG_LISTING : USER_LISTING),
      ghGraphql: (args: string[]) => {
        graphql.push(args)
        const data = Object.fromEntries([0, 1, 2, 3].map((i) => [`r${i}`, { l0: {}, l1: {} }]))
        return done(JSON.stringify({ data }))
      },
    }
    await loop.cli(['preflight', '--enforce-scope', 'example-user'], fake(replies).run)
    const asked = graphql.flatMap((args) => {
      const pairs = args.filter((arg) => /^[on]\d+=/.test(arg))
      const owners = pairs.filter((arg) => arg.startsWith('o'))
      return owners.map((owner) => {
        const i = owner.slice(1, owner.indexOf('='))
        const name = pairs.find((arg) => arg.startsWith(`n${i}=`))!
        return `${owner.split('=')[1]}/${name.split('=')[1]}`
      })
    })
    const listed = await loop.cli(['repos'], fake(replies).run)
    expect(asked.sort()).toEqual(names(listed.stdout).sort())
  })

  it('reports a scope that sets no mode as enforce', async () => {
    const loop = await makeLoop({ scopes: [{ owner: 'example-org', kind: 'org', repos: '*' }] })
    const result = await loop.cli(['repos', '--json'], world().run)
    expect(JSON.parse(result.stdout).scopes[0]).toMatchObject({
      mode: 'enforce',
      excludeForks: false,
      excludedRepos: [],
    })
  })

  it('groups scopes whose owners differ only in case, listing a repository once', async () => {
    const loop = await makeLoop({
      scopes: [
        { owner: 'Example-Org', kind: 'org', repos: ['alpha'], mode: 'enforce' },
        { owner: 'example-org', kind: 'org', repos: ['alpha', 'zeta'], mode: 'report' },
      ],
    })
    const result = await loop.cli(['repos', '--json'], world().run)
    const parsed = JSON.parse(result.stdout)
    expect(parsed.repositories).toEqual(['Example-Org/alpha', 'Example-Org/zeta'])
    expect(
      parsed.scopes.map((scope: { owner: string; mode: string }) => [scope.owner, scope.mode]),
    ).toEqual([
      ['Example-Org', 'enforce'],
      ['example-org', 'report'],
    ])
  })

  it('shows its help', async () => {
    const result = await (await loopOf()).cli(['repos', '--help'])
    expect(result.stdout).toContain('Usage: supervisor repos')
  })

  it('rejects bad arguments with exit 2', async () => {
    const loop = await loopOf()
    for (const args of [['--bogus'], ['--check', 'no-slash'], ['--check', 'a/b', '--owner', 'a']]) {
      const result = await loop.cli(['repos', ...args])
      expect(result.code).toBe(2)
      expect(result.stderr).toContain('Usage: supervisor repos')
    }
  })

  it('fails with exit 1 when gh fails or the config does not load', async () => {
    const loop = await loopOf()
    const failing: RunProcess = async () => done('', 4, 'gh: not logged in')
    const gh = await loop.cli(['repos'], failing)
    expect(gh).toMatchObject({ code: 1 })
    expect(gh.stderr).toContain('gh exited 4: gh: not logged in')
    delete loop.env.SUPERVISOR_CONFIG
    const config = await loop.cli(['repos'], world().run)
    expect(config).toMatchObject({ code: 1, stdout: '' })
    expect(config.stderr).toContain('supervisor config')
  })
})
