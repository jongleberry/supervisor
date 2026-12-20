import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { validateConfigData } from '../src/cli/config-validate.js'
import { isSweepPhase, SWEEP_PHASES } from '../src/config/phases.js'
import { cleanupLoops, makeLoop, NOW } from './helpers/loop.js'
import { lines, makeWorld, ORG_ONLY } from './helpers/wait.js'

const example = () =>
  JSON.parse(readFileSync(new URL('../examples/config.example.json', import.meta.url), 'utf8'))
const stateSchema = JSON.parse(
  readFileSync(new URL('../schemas/state.json', import.meta.url), 'utf8'),
)

const JOB = {
  id: 'job-a',
  registeredAt: '2026-01-01T00:00:00Z',
  cron: '7 */12 * * *',
  expiresAt: '2026-01-08T00:00:00Z',
  phases: ['A'],
}

describe('phaseSchedules config', () => {
  it('accepts a cron per sweep phase and rejects an unknown phase or a bad cron', () => {
    const ok = { ...example(), phaseSchedules: { A: '7 */12 * * *', G2: '*/30 * * * *' } }
    expect(validateConfigData(ok)).toEqual({ valid: true })
    expect(validateConfigData({ ...example(), phaseSchedules: { H: '0 * * * *' } }).valid).toBe(
      false,
    )
    expect(validateConfigData({ ...example(), phaseSchedules: { A: '0 6 *' } }).valid).toBe(false)
    expect(validateConfigData({ ...example(), phaseSchedules: { A: 1 } }).valid).toBe(false)
  })

  it('lists the same phases in the config schema, the state schema and the code', () => {
    const config = JSON.parse(
      readFileSync(new URL('../schemas/config.json', import.meta.url), 'utf8'),
    )
    const names = [...SWEEP_PHASES]
    expect(Object.keys(config.properties.phaseSchedules.properties)).toEqual(names)
    expect(Object.keys(stateSchema.properties.lastPhaseRunAt.properties)).toEqual(
      names.filter((name) => name !== 'G4' && name !== 'J'),
    )
    expect(stateSchema.properties.schedules.items.properties.phases.items.enum).toEqual(names)
    expect(isSweepPhase('G3')).toBe(true)
    expect(isSweepPhase('G4')).toBe(true)
    expect(isSweepPhase('J')).toBe(true)
    expect(isSweepPhase('P')).toBe(true)
    expect(isSweepPhase('H')).toBe(false)
  })
})

describe('phase-scoped state', () => {
  afterEach(cleanupLoops)

  it('records schedules per job and still accepts the single legacy schedule', async () => {
    const loop = await makeLoop()
    const { phases: _phases, ...fallback } = JOB
    const set = await loop.cli([
      'state',
      'set',
      'schedules',
      '--json',
      JSON.stringify([fallback, JOB]),
    ])
    expect(set.code).toBe(0)
    expect((await loop.state()).schedules).toEqual([fallback, JOB])
    const legacy = await loop.cli(['state', 'set', 'schedule', '--json', JSON.stringify(fallback)])
    expect(legacy.code).toBe(0)
    const bad = await loop.cli([
      'state',
      'set',
      'schedules',
      '--json',
      JSON.stringify([{ ...JOB, phases: ['H'] }]),
    ])
    expect(bad.code).toBe(1)
    const dup = await loop.cli([
      'state',
      'set',
      'schedules',
      '--json',
      JSON.stringify([{ ...JOB, phases: ['A', 'A'] }]),
    ])
    expect(dup.code).toBe(1)
  })

  it('claims a sweep with its phases and sets only those phases last-run times', async () => {
    const loop = await makeLoop()
    const start = await loop.cli(['state', 'sweep-start', '--id', 'a', '--phases', 'A, G2,A'])
    expect(start.stdout).toBe(
      `{"sweep": {"id": "a", "startedAt": "${NOW}", "phases": ["A", "G2"]}}\n`,
    )
    // A second job that comes due meanwhile is refused and reruns after the first finishes.
    expect((await loop.cli(['state', 'sweep-start', '--id', 'b'])).code).toBe(1)
    const done = await loop.cli(['state', 'sweep-done', '--id', 'a', '--phases', 'A,G2'])
    expect(done.stdout).toBe(`{"lastPhaseRunAt": {"A": "${NOW}", "G2": "${NOW}"}}\n`)
    const state = await loop.state()
    expect(state.lastPhaseRunAt).toEqual({ A: NOW, G2: NOW })
    expect(state.lastSweepAt).toBeUndefined()
    expect(state.sweep).toBeUndefined()
    expect((await loop.cli(['state', 'sweep-start', '--id', 'b'])).code).toBe(0)
  })

  it('keeps a phase newer than CLI 0.5.26 out of the lastPhaseRunAt map that CLI checks', async () => {
    // CLI 0.5.26 rejects a lastPhaseRunAt write holding any key outside this list, so a G4 time
    // there would stop a rolled-back host from finishing Phase A and releasing its claim.
    const cli0526Keys = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'G2', 'G3', 'P']
    const loop = await makeLoop()
    await loop.cli(['state', 'sweep-start', '--id', 'a', '--phases', 'A,G4'])
    const done = await loop.cli(['state', 'sweep-done', '--id', 'a', '--phases', 'A,G4'])
    expect(done.stdout).toBe(
      `{"lastPhaseRunAt": {"A": "${NOW}"}, "addedPhaseRunAt": {"G4": "${NOW}"}}\n`,
    )
    const state = await loop.state()
    expect(Object.keys(state.lastPhaseRunAt as object).every((k) => cli0526Keys.includes(k))).toBe(
      true,
    )
    expect(state.lastPhaseRunAt).toEqual({ A: NOW })
    expect(state.addedPhaseRunAt).toEqual({ G4: NOW })
    expect(stateSchema.properties.lastPhaseRunAt.properties).not.toHaveProperty('G4')
  })

  it('refuses a name that is not a sweep phase', async () => {
    const loop = await makeLoop()
    const refused = await loop.cli(['state', 'sweep-done', '--phases', 'A,H'])
    expect(refused.code).toBe(2)
    expect(refused.stderr).toContain('"H" is not a sweep phase')
  })
})

describe('update checks with phaseSchedules.A', () => {
  afterEach(cleanupLoops)

  it('leaves due checks queued for the Phase A run instead of returning updateCheckDue', async () => {
    const loop = await makeLoop({ ...ORG_ONLY, phaseSchedules: { A: '7 */12 * * *' } })
    loop.env.HH_TIMEOUT = '1m'
    await loop.seed({
      pendingUpdateChecks: [{ repo: 'example-org/example-repo', at: '2020-01-01T00:00:00Z' }],
    })
    const world = makeWorld({ replies: [{ events: [], timedOut: true }] })
    const [summary] = lines((await loop.cli(['wait'], world.run, undefined, world.io)).stdout)
    expect(summary).toEqual({
      gap: false,
      timedOut: true,
      events: 0,
      pendingUpdateChecks: ['example-org/example-repo'],
    })
    expect(world.timeouts).toEqual([60_000])
    expect((await loop.state()).pendingUpdateChecks).toHaveLength(1)
  })
})
