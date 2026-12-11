import { describe, expect, it } from 'vitest'
import { matchOwnership, parseSessions, type Claim } from '../src/pr/session-match.js'

const CLOUD = 'session_01ExampleCloud'
const LOCAL = '0c4a9d2e-1b7f-4e6a-8f53-2d9a7c1e5b84'
const OTHER = '9f1e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f'

const live = (entries: unknown[]) => parseSessions(JSON.stringify(entries))
const claim = (session: string, ids: Record<string, string> = {}): Claim => ({ session, ids })

describe('the inference from bare and typed ids', () => {
  const PANE = { 'herdr-pane': 'w2R:p2', machine: 'studio' }
  const HERE = { pane: 'w2R:p2', machine: 'studio' }
  const ELSEWHERE = { pane: 'w9:p9', machine: 'studio' }
  const claudeLive = (id: string, place: object) => ({ id, harness: 'claude', ...place })
  const codexLive = (id: string, place: object) => ({ id, harness: 'codex', ...place })
  const cloudLive = (place: object) => ({
    harness: 'claude',
    ids: { 'claude-cloud': CLOUD },
    ...place,
  })

  // A bare claim records no kind: `session: OLD` with no `ids` line, or only a pane next to it.
  const mysteryLive = (id: string, place: object) => ({ id, harness: 'mystery', ...place })

  const cases: Array<[string, Claim, unknown, string]> = [
    ['bare, no pane, other live harness id', claim('OLD'), claudeLive(OTHER, {}), 'stale'],
    ['bare, no pane, live pane only', claim('OLD'), { pane: 'w2R:p2' }, 'unknown'],
    ['bare, same pane, live claude id', claim('OLD', PANE), claudeLive(OTHER, HERE), 'stale'],
    ['bare, same pane, live codex id', claim('OLD', PANE), codexLive(OTHER, HERE), 'stale'],
    ['bare, same pane, live pane only', claim('OLD', PANE), HERE, 'live'],
    ['bare, same pane, live cloud id only', claim('OLD', PANE), cloudLive(HERE), 'live'],
    ['bare, other pane, live claude id', claim('OLD', PANE), claudeLive(OTHER, ELSEWHERE), 'stale'],
    ['bare, other pane, live pane only', claim('OLD', PANE), ELSEWHERE, 'stale'],
    [
      'typed, same pane, live pane only',
      claim('OLD', { 'claude-local': 'OLD', ...PANE }),
      HERE,
      'live',
    ],
    [
      'typed, other pane, same id',
      claim('OLD', { 'claude-local': 'OLD', ...PANE }),
      claudeLive('OLD', ELSEWHERE),
      'live',
    ],
    [
      'typed, other pane, other id',
      claim('OLD', { 'claude-local': 'OLD', ...PANE }),
      claudeLive(OTHER, ELSEWHERE),
      'stale',
    ],
    [
      'typed, other pane, other kind',
      claim('OLD', { 'claude-local': 'OLD', ...PANE }),
      codexLive(OTHER, ELSEWHERE),
      'stale',
    ],
    [
      'typed cloud, same pane, live claude id',
      claim(CLOUD, { 'claude-cloud': CLOUD, ...PANE }),
      claudeLive(LOCAL, HERE),
      'live',
    ],
    ['unknown harness, same id', claim('OLD'), mysteryLive('OLD', {}), 'live'],
    [
      'unknown harness, other id, typed claim',
      claim(LOCAL, { 'claude-local': LOCAL }),
      mysteryLive(OTHER, {}),
      'unknown',
    ],
    ['unknown harness, other id, bare claim', claim('OLD'), mysteryLive(OTHER, {}), 'unknown'],
    [
      'unknown harness, same pane, other id',
      claim('OLD', { 'claude-local': 'OLD', ...PANE }),
      mysteryLive(OTHER, HERE),
      'live',
    ],
    [
      'unknown harness, other pane, other id',
      claim('OLD', { 'claude-local': 'OLD', ...PANE }),
      mysteryLive(OTHER, ELSEWHERE),
      'stale',
    ],
    [
      'typed codex, no pane, live claude id',
      claim('t', { 'codex-thread': 't' }),
      claudeLive(LOCAL, {}),
      'unknown',
    ],
  ]

  // The table tests ownership matching, for entries the parser accepts.
  it.each(cases)('%s', (_name, theClaim, entry, expected) => {
    expect(matchOwnership(theClaim, live([entry]))).toBe(expected)
  })

  // These entries never reach matching: the parser rejects them, so no ownership is inferred.
  it('rejects an id with a matching pane and machine but no harness', () => {
    const entry = { id: 'OLD', ...HERE }
    expect(() => live([entry])).toThrow('entry 0 has an id without a harness')
  })
})
