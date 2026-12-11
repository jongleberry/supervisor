import { describe, expect, it } from 'vitest'
import { parseSessions } from '../src/pr/session-match.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
import { sessionsFile, unexpected } from './helpers/pr-ownership.js'

describe('supervisor pr ownership usage', () => {
  it('exits 2 with usage on a bad command line or session file', async () => {
    const good = await sessionsFile([{ id: 'a', harness: 'claude' }])
    const cases: string[][] = [
      ['pr', 'ownership'],
      ['pr', 'ownership', 'nope', '--sessions', good],
      ['pr', 'ownership', REPO],
      ['pr', 'ownership', REPO, '--sessions', '/nonexistent/sessions.json'],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile('{')],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([])],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile('{"sessions": 1}')],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([' '])],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([{ name: 'x' }])],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([{ pane: 5 }])],
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([{ ids: ['a'] }])],
      ['pr', 'ownership', REPO, '--sessions', good, '--bogus'],
      ['pr', 'ownership', REPO, '--sessions', good, '--apply-taxonomy'],
      ['pr', 'ownership', REPO, '--sessions', good, '--pr', '5'],
      ['pr', 'ownership', REPO, '--sessions', good, '--apply-taxonomy', '--pr', 'x'],
    ]
    for (const args of cases) {
      const res = await runPrCli(args, unexpected)
      expect(res.code, args.join(' ')).toBe(2)
      expect(res.stderr).toContain('Usage: supervisor pr ownership')
    }
  })

  it('prints help and parses session lists', async () => {
    for (const flag of ['--help', '-h']) {
      const res = await runPrCli(['pr', 'ownership', flag], unexpected)
      expect(res.code).toBe(0)
      expect(res.stdout).toContain('Usage: supervisor pr ownership')
    }
    expect((await runPrCli(['--help'], unexpected)).stdout).toContain('pr ownership')
    expect(
      parseSessions('[{"id": " a ", "harness": "claude"}, {"id": "b", "harness": "codex"}]').map(
        (s) => [...s.values],
      ),
    ).toEqual([['a'], ['b']])
  })
})
