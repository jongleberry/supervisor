import { describe, expect, it } from 'vitest'
import { matchOwnership, parseSessions, type Claim } from '../src/pr/session-match.js'

const CLOUD = 'session_01ExampleCloud'
const LOCAL = '0c4a9d2e-1b7f-4e6a-8f53-2d9a7c1e5b84'
const OTHER = '9f1e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f'

const live = (entries: unknown[]) => parseSessions(JSON.stringify(entries))
const claudes = (...ids: string[]) => live(ids.map((id) => ({ id, harness: 'claude' })))
const claim = (session: string, ids: Record<string, string> = {}): Claim => ({ session, ids })

describe('parseSessions', () => {
  it('accepts a sessions wrapper and rich entries', () => {
    expect(parseSessions('{"sessions": [{"id": "a", "harness": "claude"}]}')).toHaveLength(1)
    const [rich] = live([
      {
        id: LOCAL,
        harness: 'claude',
        ids: { 'claude-cloud': CLOUD },
        pane: 'w2R:p2',
        workspace: 'w2R',
        machine: 'studio',
      },
    ])
    expect([...rich!.values]).toEqual([LOCAL, CLOUD])
    expect([...rich!.typed]).toEqual([
      ['claude-local', LOCAL],
      ['claude-cloud', CLOUD],
    ])
    expect(rich).toMatchObject({ pane: 'w2R:p2', machine: 'studio' })
  })

  it('keeps an id of an unknown harness for exact matching only', () => {
    const [mystery] = live([{ id: 'x', harness: 'mystery', pane: 'w1:p1' }])
    expect([...mystery!.values]).toEqual(['x'])
    expect(mystery!.typed.size).toBe(0)
    expect(mystery).toMatchObject({ pane: 'w1:p1' })
  })

  it('treats an inherited property name as an unknown harness', () => {
    for (const harness of ['constructor', '__proto__', 'toString']) {
      const [entry] = parseSessions(JSON.stringify([{ id: 'x', harness }]))
      expect([...entry!.values], harness).toEqual(['x'])
      expect(entry!.typed.size, harness).toBe(0)
    }
  })

  it('keeps a Codex row with no id when it names a pane', () => {
    const [codex] = live([{ harness: 'codex', pane: 'w1:p1', machine: 'studio' }])
    expect(codex!.values.size).toBe(0)
  })

  it('rejects malformed lists and entries', () => {
    const bad = [
      '{',
      '{"sessions": 1}',
      '[]',
      '[" "]',
      '["a"]',
      '[{"id": "a"}]',
      '[{"name": "x"}]',
      '[{"pane": 5}]',
      '[{"ids": ["a"]}]',
      '[{"id": "a", "harness": "claude", "ids": {"claude-cloud": ""}}]',
    ]
    for (const text of bad) expect(() => parseSessions(text), text).toThrow()
  })
})

describe('matchOwnership', () => {
  it('matches an old one-id claim against typed ids and reports a missing one stale', () => {
    expect(matchOwnership(claim('a'), claudes('a', 'b'))).toBe('live')
    expect(matchOwnership(claim('gone'), claudes('a', 'b'))).toBe('stale')
    expect(matchOwnership(claim('gone'), live([{ id: LOCAL, harness: 'claude' }]))).toBe('stale')
    expect(matchOwnership(claim(LOCAL), live([{ id: LOCAL, harness: 'claude' }]))).toBe('live')
  })

  it('matches any recorded id, so a cloud id finds a session that lists it', () => {
    const list = live([{ id: LOCAL, harness: 'claude', ids: { 'claude-cloud': CLOUD } }])
    expect(matchOwnership(claim(CLOUD), list)).toBe('live')
    expect(matchOwnership(claim(OTHER, { 'claude-cloud': CLOUD }), list)).toBe('live')
  })

  it('reports a cloud-only claim unknown when the list carries only local ids and panes', () => {
    const list = live([{ id: LOCAL, harness: 'claude', pane: 'w2R:p2', machine: 'studio' }])
    expect(matchOwnership(claim(CLOUD), list)).toBe('unknown')
    expect(matchOwnership(claim(CLOUD, { 'claude-cloud': CLOUD }), list)).toBe('unknown')
    expect(matchOwnership(claim(CLOUD), claudes(LOCAL))).toBe('unknown')
    expect(matchOwnership(claim(CLOUD), live([{ pane: 'w1:p1' }]))).toBe('unknown')
  })

  it('judges a cloud claim stale once the list carries cloud ids', () => {
    const list = live([
      { id: LOCAL, harness: 'claude', ids: { 'claude-cloud': 'session_01Other' } },
    ])
    expect(matchOwnership(claim(CLOUD), list)).toBe('stale')
  })

  it('treats a bare local claim and a bare live id as carrying any harness id kind', () => {
    const codex = live([{ id: OTHER, harness: 'codex' }])
    expect(matchOwnership(claim('old-id'), codex)).toBe('stale')
    expect(matchOwnership(claim(OTHER, { 'claude-local': LOCAL }), claudes('x'))).toBe('stale')
  })

  it('counts a pane on the same machine as live, Codex rows with no id included', () => {
    const ids = { 'codex-thread': 'thread-1', 'herdr-pane': 'w1:p1', machine: 'studio' }
    const list = live([{ harness: 'codex', pane: 'w1:p1', machine: 'studio' }])
    expect(matchOwnership(claim('thread-1', ids), list)).toBe('live')
    // A claim and a live entry that name no machine still match by pane.
    expect(matchOwnership(claim('t', { 'herdr-pane': 'w1:p1' }), list)).toBe('live')
    expect(matchOwnership(claim('t', ids), live([{ pane: 'w1:p1' }]))).toBe('live')
  })

  it('reports a reused pane stale when the harness ids of the same kind differ', () => {
    const ids = { 'claude-local': LOCAL, 'herdr-pane': 'w2R:p2', machine: 'studio' }
    const reused = live([{ id: OTHER, harness: 'claude', pane: 'w2R:p2', machine: 'studio' }])
    expect(matchOwnership(claim(LOCAL, ids), reused)).toBe('stale')
    // Ids of different kinds never contradict each other.
    const codex = live([{ id: OTHER, harness: 'codex', pane: 'w2R:p2', machine: 'studio' }])
    expect(matchOwnership(claim(LOCAL, ids), codex)).toBe('live')
    // The same session under the pane matches by id.
    const same = live([{ id: LOCAL, harness: 'claude', pane: 'w2R:p2', machine: 'studio' }])
    expect(matchOwnership(claim(LOCAL, ids), same)).toBe('live')
  })

  it('does not match a pane id that collides across machines', () => {
    const ids = { 'claude-local': LOCAL, 'herdr-pane': 'w2R:p2', machine: 'studio' }
    const elsewhere = live([{ pane: 'w2R:p2', machine: 'laptop' }])
    expect(matchOwnership(claim(LOCAL, ids), elsewhere)).toBe('stale')
    const noId = { 'herdr-pane': 'w2R:p2', machine: 'studio' }
    expect(matchOwnership(claim(CLOUD, noId), elsewhere)).toBe('stale')
  })

  it('does not count a workspace or machine as a kind of id', () => {
    const ids = { 'herdr-workspace': 'w2R', machine: 'studio' }
    expect(matchOwnership(claim(CLOUD, ids), live([{ id: LOCAL, harness: 'claude' }]))).toBe(
      'unknown',
    )
  })

  it('matches machine labels without regard to case', () => {
    const list = live([{ harness: 'codex', pane: 'w1:p1', machine: 'Studio' }])
    expect(matchOwnership(claim('t', { 'herdr-pane': 'w1:p1', machine: 'studio' }), list)).toBe(
      'live',
    )
    expect(matchOwnership(claim('t', { 'herdr-pane': 'w1:p1', machine: 'STUDIO' }), list)).toBe(
      'live',
    )
  })

  it('keeps places named in a live entry out of the id match', () => {
    const list = live([
      {
        id: OTHER,
        harness: 'claude',
        ids: { 'herdr-pane': 'w1:p1', machine: 'laptop', 'herdr-workspace': 'w1' },
      },
    ])
    expect(list[0]).toMatchObject({ pane: 'w1:p1', machine: 'laptop' })
    expect([...list[0]!.values]).toEqual([OTHER])
    const ids = { 'herdr-pane': 'w1:p1', 'herdr-workspace': 'w1', machine: 'studio' }
    expect(matchOwnership(claim('t', ids), list)).toBe('stale')
    expect(matchOwnership(claim('t', { 'herdr-workspace': 'w1' }), list)).toBe('stale')
  })

  it('treats a bare session on a reused pane as reused when the pane has a harness id', () => {
    const ids = { 'herdr-pane': 'w2R:p2', machine: 'studio' }
    const reused = live([{ id: OTHER, harness: 'claude', pane: 'w2R:p2', machine: 'studio' }])
    expect(matchOwnership(claim(LOCAL, ids), reused)).toBe('stale')
    // A cloud id in the live entry is not a harness id, and a cloud-only claim is no bare local id.
    const cloud = live([
      { pane: 'w2R:p2', machine: 'studio', ids: { 'claude-cloud': 'session_01Z' } },
    ])
    expect(matchOwnership(claim(LOCAL, ids), cloud)).toBe('live')
    expect(matchOwnership(claim(CLOUD, ids), reused)).toBe('live')
  })

  it('does not call a pane-only owner stale when the list carries no panes', () => {
    const ids = { 'herdr-pane': 'w2R:p2', machine: 'studio' }
    expect(matchOwnership(claim('w2R:p2', ids), claudes(OTHER))).toBe('unknown')
    expect(matchOwnership(claim('w2R:p2', ids), live([{ pane: 'w9:p9' }]))).toBe('stale')
  })
})
