import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import {
  bareKind,
  collectSessionIds,
  formatIds,
  parseIds,
  primarySession,
} from '../src/pr/session-ids.js'
import { runPrCli } from './helpers/pr-list.js'
import { unexpected } from './helpers/pr-ownership.js'

const CLAUDE_ENV = {
  CLAUDE_CODE_SESSION_ID: 'local-1',
  CLAUDE_CODE_BRIDGE_SESSION_ID: 'session_01Example',
  HERDR_PANE_ID: 'w2R:p2',
  HERDR_WORKSPACE_ID: 'w2R',
  SUPERVISOR_MACHINE: 'Studio',
}

describe('session ids', () => {
  it('collects the ids of the environment and the machine, only with a pane', () => {
    expect(collectSessionIds(CLAUDE_ENV)).toEqual({
      'claude-local': 'local-1',
      'claude-cloud': 'session_01Example',
      'herdr-pane': 'w2R:p2',
      'herdr-workspace': 'w2R',
      machine: 'studio',
    })
    expect(collectSessionIds({ CODEX_THREAD_ID: 'thread-1' })).toEqual({
      'codex-thread': 'thread-1',
    })
    // The hostname is never recorded: without SUPERVISOR_MACHINE a pane has no machine.
    expect(collectSessionIds({ HERDR_PANE_ID: 'w1:p1' })).toEqual({ 'herdr-pane': 'w1:p1' })
  })

  it('leaves out values that cannot be recorded', () => {
    expect(collectSessionIds({ GROK_SESSION_ID: 'a b', ANTIGRAVITY_CONVERSATION_ID: ' ' })).toEqual(
      {},
    )
    expect(collectSessionIds({ HERDR_PANE_ID: 'w1:p1', SUPERVISOR_MACHINE: 'a b' })).toEqual({
      'herdr-pane': 'w1:p1',
    })
    expect(collectSessionIds({ HERDR_PANE_ID: 'w1:p1', SUPERVISOR_MACHINE: ' ' })).toEqual({
      'herdr-pane': 'w1:p1',
    })
  })

  it('formats and parses ids lines, and names the kind of a bare id', () => {
    const ids = { b: '2', a: '1' }
    expect(formatIds(ids)).toBe('a=1, b=2')
    expect(parseIds('a=1, b=2').ids).toEqual({ a: '1', b: '2' })
    expect(parseIds('a=1, a=2').error).toContain('twice')
    expect(parseIds('a').error).toContain("'a'")
    expect(bareKind('session_01X')).toBe('claude-cloud')
    expect(bareKind('abc')).toBe('session')
  })

  it('picks the harness id, else the cloud id, else the pane, else nothing', () => {
    expect(primarySession({ 'claude-cloud': 'c', 'claude-local': 'l', 'herdr-pane': 'p' })).toBe(
      'l',
    )
    expect(primarySession({ 'claude-cloud': 'c', 'herdr-pane': 'p' })).toBe('c')
    expect(primarySession({ 'herdr-pane': 'p', machine: 'm' })).toBe('p')
    expect(primarySession({})).toBeNull()
  })
})

describe('supervisor session-ids', () => {
  const run = async (args: string[], env: Record<string, string>) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runCli(['session-ids', ...args], {
      env,
      stdout: (t) => out.push(t),
      stderr: (t) => err.push(t),
      startMcp: async () => undefined,
      runProcess: unexpected,
      shepherdStatus: async () => {
        throw new Error('unexpected')
      },
      now: () => new Date(0),
    })
    return { code, stdout: out.join(''), stderr: err.join('') }
  }

  it('prints ids as lines or JSON', async () => {
    const lines = await run([], CLAUDE_ENV)
    expect(lines.code).toBe(0)
    expect(lines.stdout).toBe(
      'claude-local=local-1\nclaude-cloud=session_01Example\nherdr-pane=w2R:p2\nherdr-workspace=w2R\nmachine=studio\n',
    )
    const json = await run(['--json'], CLAUDE_ENV)
    expect(JSON.parse(json.stdout)).toEqual({
      session: 'local-1',
      ids: collectSessionIds(CLAUDE_ENV),
    })
    expect((await run([], {})).stdout).toBe('No session ids are set.\n')
    expect(JSON.parse((await run(['--json'], {})).stdout)).toEqual({ session: null, ids: {} })
  })

  it('prints help and rejects unknown arguments', async () => {
    expect((await run(['--help'], {})).stdout).toContain('Usage: supervisor session-ids')
    expect((await run(['-h'], {})).code).toBe(0)
    const bad = await run(['--bogus'], {})
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain('Usage: supervisor session-ids')
    expect((await run(['extra'], {})).code).toBe(2)
    expect((await runPrCli(['--help'], unexpected)).stdout).toContain('session-ids')
  })
})
