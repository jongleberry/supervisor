import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { FIELDS } from '../src/state/schema.js'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

const REPO = 'example-org/example.js'
const PENDING = { start: '2026-01-01', end: '2026-01-07', id: `${REPO} 2026-01-01..2026-01-07` }
const OLD = '2025-12-01T00:00:00Z'

/** The top-level fields CLI 0.5.26 knows; it checks some of them against closed key lists. */
const FIELDS_0_5_26 = [
  'lastSweepAt',
  'commandsThrough',
  'reviewedComments',
  'lateReview',
  'schedule',
  'schedules',
  'lastPhaseRunAt',
  'escalations',
  'hookHarness',
  'handledFailures',
  'intake',
  'scheduledPrompts',
  'delegations',
  'routed',
  'watches',
  'quietMerges',
  'mergeRecords',
  'pendingMoves',
  'sweep',
  'pendingUpdateChecks',
]
const PHASES_0_5_26 = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'G2', 'G3', 'P']

describe('the weekly miss-rate report cursor', () => {
  afterEach(cleanupLoops)

  it('sets a repository whose name holds a dot, keeping through and a pending period', async () => {
    const loop = await makeLoop()
    const keys = ['state', 'set', 'missRateReports', REPO, '--json']
    expect((await loop.cli([...keys, JSON.stringify({ pending: PENDING })])).code).toBe(0)
    expect((await loop.state()).missRateReports).toEqual({ [REPO]: { pending: PENDING } })
    const both = { through: '2025-12-31', pending: PENDING }
    expect((await loop.cli([...keys, JSON.stringify(both)])).code).toBe(0)
    expect((await loop.state()).missRateReports).toEqual({ [REPO]: both })
    expect((await loop.cli([...keys, '{"through":"2026-01-07"}'])).code).toBe(0)
    expect((await loop.state()).missRateReports).toEqual({ [REPO]: { through: '2026-01-07' } })
  })

  it('refuses a cursor that is not a date, or a pending period without an id', async () => {
    const loop = await makeLoop()
    const keys = ['state', 'set', 'missRateReports', REPO, '--json']
    expect((await loop.cli([...keys, '{"through":"yesterday"}'])).code).toBe(1)
    const noId = '{"pending":{"start":"2026-01-01","end":"2026-01-07"}}'
    expect((await loop.cli([...keys, noId])).code).toBe(1)
    expect((await loop.cli([...keys, '{"extra":1}'])).code).toBe(1)
    await expect(loop.state()).rejects.toThrow('ENOENT')
  })

  it('survives the route pruning that drops done routes after seven days', async () => {
    const commands = [
      ['state', 'annotate-route', '--match', 'target', '--note', 'n'],
      ['state', 'route', '--what', 'new', '--to', 'owner'],
    ]
    for (const command of commands) {
      const loop = await makeLoop()
      await loop.seed({
        missRateReports: { [REPO]: { through: '2026-01-07' } },
        routed: [{ what: 'old', doneAt: OLD }, { what: 'target' }],
      })
      expect((await loop.cli(command)).code).toBe(0)
      const state = await loop.state()
      const whats = (state.routed as { what: string }[]).map((entry) => entry.what)
      expect(whats).not.toContain('old')
      expect(whats).toContain('target')
      expect(state.missRateReports).toEqual({ [REPO]: { through: '2026-01-07' } })
    }
  })

  it('leaves what CLI 0.5.26 checks against a closed key list as it was', async () => {
    const schema = JSON.parse(await readFile('schemas/state.json', 'utf8')) as {
      properties: { lastPhaseRunAt: { properties: object } }
    }
    // Fields added after 0.5.26, which it never reads or writes.
    const added = [
      'missRateReports',
      'addedPhaseRunAt',
      'promotedThrough',
      'promotedRecent',
      'heldDependencyUpdates',
    ]
    expect(Object.keys(FIELDS).filter((name) => !added.includes(name))).toEqual(FIELDS_0_5_26)
    expect(Object.keys(schema.properties.lastPhaseRunAt.properties)).toEqual(PHASES_0_5_26)
  })

  it('matches a route exactly when asked, so a longer description does not collide', async () => {
    const loop = await makeLoop()
    await loop.seed({
      routed: [
        { what: 'miss-rate-report' },
        { what: 'main-failure: example-org/miss-rate-report' },
      ],
    })
    const args = ['state', 'annotate-route', '--match', 'miss-rate-report', '--done']
    const loose = await loop.cli(args)
    expect(loose.stderr).toBe(
      "annotate-route: 2 entries match 'miss-rate-report'; need exactly 1\n",
    )
    expect((await loop.cli([...args, '--exact'])).code).toBe(0)
    const routed = (await loop.state()).routed as { what: string; doneAt?: string }[]
    expect(routed.map((entry) => [entry.what, entry.doneAt !== undefined])).toEqual([
      ['miss-rate-report', true],
      ['main-failure: example-org/miss-rate-report', false],
    ])
  })
})
