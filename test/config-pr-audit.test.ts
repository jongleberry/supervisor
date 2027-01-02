import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ConfigError } from '../src/config/load.js'
import { resolvePrAudit, resolveRouteParser } from '../src/pr/audit-settings.js'
import { writePrConfig } from './helpers/pr.js'

let temp: string
let path: string

const scopes = [
  {
    owner: 'example-org',
    kind: 'org',
    repos: ['web'],
    prAudit: { routePatterns: ['src/routes/{route}/+page.svelte'], remainingIssueLimit: 5 },
  },
  { owner: 'example-org', kind: 'org', repos: '*' },
]

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-pr-audit-config-'))
  path = await writePrConfig(temp, 'config.json', { scopes })
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('resolveRouteParser', () => {
  it('uses the matching scope patterns, else the App Router layout', async () => {
    const env = { SUPERVISOR_CONFIG: path }
    const web = await resolveRouteParser(env, temp, 'example-org/web')
    expect(web('src/routes/billing/+page.svelte')).toBe('/billing')
    expect(web('app/billing/page.tsx')).toBeUndefined()
    const other = await resolveRouteParser(env, temp, 'example-org/api')
    expect(other('app/billing/page.tsx')).toBe('/billing')
    const unscoped = await resolveRouteParser(env, temp, 'stranger/api')
    expect(unscoped('app/billing/page.tsx')).toBe('/billing')
  })

  it('reads the remaining issue limit, leaving it undefined when unset', async () => {
    const env = { SUPERVISOR_CONFIG: path }
    expect((await resolvePrAudit(env, temp, 'example-org/web')).limit).toBe(5)
    expect((await resolvePrAudit(env, temp, 'example-org/api')).limit).toBeUndefined()
    expect((await resolvePrAudit({}, temp, 'example-org/web')).limit).toBeUndefined()
    const bad = await writePrConfig(temp, 'bad-limit.json', {
      scopes: [
        { owner: 'example-org', kind: 'org', repos: '*', prAudit: { remainingIssueLimit: 0 } },
      ],
    })
    await expect(
      resolvePrAudit({ SUPERVISOR_CONFIG: bad }, temp, 'example-org/web'),
    ).rejects.toThrow(/remainingIssueLimit|minimum/)
  })

  it('falls back to App Router without a configuration file, and rejects a broken one', async () => {
    const missing = await resolveRouteParser({}, temp, 'example-org/web')
    expect(missing('app/billing/page.tsx')).toBe('/billing')
    const broken = join(temp, 'broken.json')
    await writeFile(broken, '{ nope')
    await expect(
      resolveRouteParser({ SUPERVISOR_CONFIG: broken }, temp, 'example-org/web'),
    ).rejects.toBeInstanceOf(ConfigError)
    const invalid = await writePrConfig(temp, 'invalid.json', {
      scopes: [
        { owner: 'example-org', kind: 'org', repos: '*', prAudit: { routePatterns: ['x'] } },
      ],
    })
    await expect(
      resolveRouteParser({ SUPERVISOR_CONFIG: invalid }, temp, 'example-org/web'),
    ).rejects.toThrow(/pattern/)
  })
})
