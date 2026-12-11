import { describe, expect, it } from 'vitest'
import { REPO, runPrCli } from './helpers/pr-list.js'
import { MARKER, pageOf, pullNode, sessionsFile, world } from './helpers/pr-ownership.js'

const CLOUD = 'session_01ExampleCloud'
const LOCAL = '0c4a9d2e-1b7f-4e6a-8f53-2d9a7c1e5b84'

const body = (session: string, ids: string, role = 'author') =>
  `${MARKER}\n- harness: claude-code\n- version: 1\n- models: m\n- session: ${session}\n` +
  `${ids === '' ? '' : `- ids: ${ids}\n`}- role: ${role}\n<!-- /supervisor:provenance -->`

describe('supervisor pr ownership with several ids', () => {
  const report = async (bodies: string[], sessions: unknown) => {
    const pulls = bodies.map((text, i) => pullNode({ number: i + 1, body: text }))
    const gh = world([pageOf(pulls)], {})
    const res = await runPrCli(
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile(sessions), '--json'],
      gh.run,
    )
    expect(res.code).toBe(0)
    const parsed = JSON.parse(res.stdout) as {
      pulls: Array<{ number: number; ownership: string; owner: unknown }>
    }
    return parsed.pulls.map((p) => `${p.number}:${p.ownership}`)
  }

  it('finds a live owner through any id, pane or machine', async () => {
    const live = [
      {
        id: LOCAL,
        harness: 'claude',
        ids: { 'claude-cloud': CLOUD },
        pane: 'w2R:p2',
        machine: 'studio',
      },
      { harness: 'codex', pane: 'w1:p1', machine: 'studio' },
    ]
    const found = await report(
      [
        body(CLOUD, ''),
        body(LOCAL, `claude-cloud=${CLOUD}, claude-local=${LOCAL}`),
        body('thread-1', 'codex-thread=thread-1, herdr-pane=w1:p1, machine=studio'),
      ],
      live,
    )
    expect(found).toEqual([])
  })

  it('reports unknown, stale and reused panes', async () => {
    const live = [{ id: LOCAL, harness: 'claude', pane: 'w2R:p2', machine: 'studio' }]
    const reused = 'claude-local=old-id, herdr-pane=w2R:p2, machine=studio'
    const elsewhere = 'claude-local=old-id, herdr-pane=w2R:p2, machine=laptop'
    expect(
      await report(
        [body(CLOUD, ''), body('old-id', reused), body('old-id', elsewhere), body('old-id', '')],
        live,
      ),
    ).toEqual(['1:unknown', '2:stale', '3:stale', '4:stale'])
  })

  it('prints unknown claims in the text report', async () => {
    const gh = world([pageOf([pullNode({ number: 9, body: body(CLOUD, '') })])], {})
    const file = await sessionsFile([{ id: LOCAL, harness: 'claude' }])
    const res = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
    expect(res.stdout).toBe(
      `#9  PR 9\n  unknown: author session ${CLOUD} records only ids the live list does not carry\n`,
    )
  })
})
