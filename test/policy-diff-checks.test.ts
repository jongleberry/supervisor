import { describe, expect, it } from 'vitest'
import { diffOf } from './helpers/diff.js'
import { check, fixture, policyDir } from './helpers/pull.js'

const POLICY = ['--dir', policyDir('pull-facts'), '--json']

describe('supervisor policy check runs the diff checks', () => {
  it('lets a clean diff through to the policy', async () => {
    const { code, stdout } = await check(fixture(), POLICY)
    expect(code).toBe(0)
    expect(JSON.parse(stdout).blockers).toEqual([])
  })

  it('escalates an always-human hit whatever the policy says', async () => {
    const diff = diffOf({ path: 'src/q.ts', lines: ['+  DROP TABLE users'], start: 9 })
    const { code, stdout } = await check(fixture({ diff }), POLICY)
    const result = JSON.parse(stdout)
    expect(code).toBe(1)
    expect(result.policyNextStep.action).toBe('merge')
    expect(result.nextStep.action).toBe('escalate')
    expect(result.blockers).toEqual([
      'always-human: irreversible delete: src/q.ts:9: +DROP TABLE users',
    ])
  })

  it('keeps a secret out of the blocker text', async () => {
    const secret = 'ghp_' + 'a'.repeat(36)
    const diff = diffOf({ path: 'src/k.ts', lines: [`+const t = '${secret}'`], start: 3 })
    const { stdout } = await check(fixture({ diff }), POLICY)
    expect(JSON.parse(stdout).blockers).toEqual([
      "always-human: secret token: src/k.ts:3: +const t = '[redacted]'",
    ])
    expect(stdout).not.toContain(secret)
  })

  it('escalates a test change too long to ask about, with its length as the reason', async () => {
    const diff = diffOf({ path: 'test/a.test.ts', lines: Array(200).fill('+' + 'a'.repeat(999)) })
    const { code, stdout } = await check(fixture({ diff }), ['--dir', policyDir('pull-facts')])
    expect(code).toBe(1)
    expect(stdout).toMatch(
      /test trade-off: test change no classifier can read: test\/a\.test\.ts: its diff is \d+ characters long/,
    )
  })

  it('escalates when GitHub returns a body that is not a diff', async () => {
    const { code, stdout } = await check(fixture({ diff: '{"message":"oops"}\n' }), POLICY)
    const result = JSON.parse(stdout)
    expect(code).toBe(1)
    expect(result.nextStep.action).toBe('escalate')
    expect(result.blockers[0]).toContain("no 'diff --git' header")
  })

  it('escalates when the diff has a truncated hunk', async () => {
    const diff = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,3 @@\n ctx\n'
    const { code, stdout } = await check(fixture({ diff }), POLICY)
    const result = JSON.parse(stdout)
    expect(code).toBe(1)
    expect(result.nextStep.action).toBe('escalate')
    expect(result.blockers[0]).toContain('The diff checks could not run')
    expect(result.blockers[0]).toContain('truncated')
  })

  it('escalates when the diff cannot be read whole', async () => {
    const { code, stdout } = await check(fixture({ diffCode: 1 }), POLICY)
    const result = JSON.parse(stdout)
    expect(code).toBe(1)
    expect(result.nextStep.action).toBe('escalate')
    expect(result.blockers[0]).toContain('The diff checks could not run')
  })
})
