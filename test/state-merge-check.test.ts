import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pullCheckResult } from '../src/policy/requested-check.js'
import type { StateContext } from '../src/state/context.js'
import { logCheck, logHold } from '../src/policylog/store.js'
import { checkedForRecord } from '../src/state/merge-check.js'

vi.mock('../src/policy/requested-check.js', () => ({ pullCheckResult: vi.fn() }))
vi.mock('../src/policy/check-input.js', () => ({
  readClassifiers: vi.fn(async () => ({ results: {} })),
}))
vi.mock('../src/policylog/store.js', () => ({
  logCheck: vi.fn(),
  logHold: vi.fn(),
  warnOnStderr: vi.fn(),
}))
vi.mock('../src/config/policy.js', () => ({ reviewerFromConfig: vi.fn(async () => undefined) }))

const HEAD = 'a'.repeat(40)
const PR = 'example-org/example-repo#7'
const rule = { purpose: 'Docs merge', sourceFile: 'approvals.yml' }
const ctx = {
  dir: '/state',
  now: () => '2026-01-02T03:04:05Z',
  env: {},
  run: vi.fn(),
  shepherdStatus: vi.fn(),
} as unknown as StateContext

/** A check result that allows the merge, with `changes` laid over it. */
function allowed(changes: Record<string, unknown> = {}) {
  return {
    files: [
      { file: 'docs/a.md', rules: [rule, rule] },
      { file: 'docs/b.md', rules: [] },
    ],
    seats: [{ count: 1, from: ['humans'], filledBy: ['someone'], remaining: 0, authorOnly: false }],
    authorOnlyWarnings: [],
    nextStep: { action: 'merge' },
    pull: { repository: 'Example-Org/example-repo', number: 7, head: HEAD.toUpperCase() },
    readiness: { ready: true, action: 'merge' },
    blockers: [],
    classifiers: {},
    ...changes,
  }
}

async function refusal(changes: Record<string, unknown>): Promise<string> {
  vi.mocked(pullCheckResult).mockResolvedValue(allowed(changes) as never)
  return await checkedForRecord(PR, HEAD, undefined, ctx).then(
    () => 'recorded',
    (error: Error) => error.message,
  )
}

describe('checkedForRecord', () => {
  beforeEach(() => {
    vi.mocked(pullCheckResult).mockReset()
  })

  it('keeps each rule once and the seats, and checks the pull request from the config alone', async () => {
    const result = allowed()
    vi.mocked(pullCheckResult).mockResolvedValue(result as never)
    const kept = await checkedForRecord(PR, HEAD, '/c.json', ctx)
    expect(kept).toEqual({
      check: result,
      rules: [rule],
      classifiers: {},
      seats: [{ count: 1, from: ['humans'], filledBy: ['someone'] }],
      readiness: { ready: true, action: 'merge' },
    })
    expect(vi.mocked(pullCheckResult).mock.calls[0]).toMatchObject([
      'example-org/example-repo',
      '7',
      { results: {} },
      { supervisorPolicy: false },
      { env: {}, runProcess: ctx.run, shepherdStatus: ctx.shepherdStatus },
      undefined,
    ])
  })

  it("records pr-shepherd's own action for a stack-ready layer, not a made-up merge", async () => {
    const readiness = { ready: true, action: 'cancel' }
    vi.mocked(pullCheckResult).mockResolvedValue(allowed({ readiness }) as never)
    const kept = await checkedForRecord(PR, HEAD, undefined, ctx, undefined, 'merge-stack')
    expect(kept.readiness).toEqual({ ready: true, action: 'cancel' })
  })

  it('asks pr-shepherd for the stack-merge answer only for merge-stack', async () => {
    vi.mocked(pullCheckResult).mockResolvedValue(allowed() as never)
    vi.mocked(ctx.shepherdStatus).mockReset().mockResolvedValue({ action: 'merge' })
    await checkedForRecord(PR, HEAD, undefined, ctx, undefined, 'merge-stack')
    const deps = vi.mocked(pullCheckResult).mock.calls[0]![4] as {
      shepherdStatus: (pull: string, cwd: string) => Promise<unknown>
    }
    expect(deps.shepherdStatus).not.toBe(ctx.shepherdStatus)
    await deps.shepherdStatus('example-org/example-repo#7', '/work')
    expect(ctx.shepherdStatus).toHaveBeenCalledWith('example-org/example-repo#7', '/work', {
      stackMerge: true,
    })
  })

  it('also logs a hold when only an active auto-merge request kept an allowed merge from ready', async () => {
    const answer = { action: 'cancel', activeMerge: true as const, log: 'auto-merge is on' }
    vi.mocked(ctx.shepherdStatus).mockResolvedValue(answer)
    vi.mocked(pullCheckResult).mockImplementation((async (...args: unknown[]) => {
      const deps = args[4] as { shepherdStatus: (pull: string, cwd: string) => Promise<unknown> }
      await deps.shepherdStatus(PR, '/work')
      const readiness = { ready: false, action: 'cancel' }
      const nextStep = { action: 'shepherd', reason: 'r' }
      return allowed({ readiness, nextStep, policyNextStep: { action: 'merge' } })
    }) as never)
    vi.mocked(logHold).mockClear()
    const message = await checkedForRecord(PR, HEAD, undefined, ctx, undefined, 'merge-stack').then(
      () => 'recorded',
      (error: Error) => error.message,
    )
    expect(message).toContain('"shepherd"')
    expect(logHold).toHaveBeenCalledWith(
      '/state',
      PR,
      HEAD,
      '2026-01-02T03:04:05Z',
      'pr-shepherd holds it at the first check: auto-merge is on',
      expect.any(Function),
    )
    // Without a log line the reason still says what held it.
    vi.mocked(ctx.shepherdStatus).mockResolvedValue({ action: 'cancel', activeMerge: true })
    await checkedForRecord(PR, HEAD, undefined, ctx, undefined, 'merge-stack').catch(() => 0)
    expect(vi.mocked(logHold).mock.calls[1]![4]).toContain('merge-queue entry is active')
    // A blocker that settles the outcome first is not an auto-merge hold.
    vi.mocked(logHold).mockClear()
    vi.mocked(pullCheckResult).mockImplementation((async (...args: unknown[]) => {
      const deps = args[4] as { shepherdStatus: (pull: string, cwd: string) => Promise<unknown> }
      await deps.shepherdStatus(PR, '/work')
      const nextStep = { action: 'escalate', reason: 'always-human' }
      return allowed({ nextStep, policyNextStep: { action: 'merge' }, blockers: ['x'] })
    }) as never)
    await checkedForRecord(PR, HEAD, undefined, ctx, undefined, 'merge-stack').catch(() => 0)
    expect(logHold).not.toHaveBeenCalled()
    vi.mocked(ctx.shepherdStatus).mockReset()
  })

  it('checks the pull request against the reviewer the caller resolved, not the configured one', async () => {
    vi.mocked(pullCheckResult).mockResolvedValue(allowed() as never)
    await checkedForRecord(PR, HEAD, undefined, ctx, 'cli-reviewer')
    expect(vi.mocked(pullCheckResult).mock.calls[0]![5]).toBe('cli-reviewer')
  })

  it('refuses a result that does not allow the merge', async () => {
    const other = { ...allowed().pull }
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ pull: { ...other, number: 70 } }, 'is of Example-Org/example-repo#70, not --pr'],
      [{ pull: { ...other, head: 'b'.repeat(40) } }, `is of head ${'b'.repeat(40)}, not --head`],
      [{ nextStep: { action: 'escalate', reason: 'why' } }, '"escalate" (why), not "merge"'],
      [{ nextStep: { action: 'request_review', depth: 'quick' } }, '"request_review", not'],
      [{ blockers: ['draft'] }, 'has blockers: ["draft"]'],
      [{ readiness: { ready: false, action: 'wait' } }, '(its action is "wait")'],
      [{ authorOnlyWarnings: ['x'] }, 'author-only warnings'],
      [{ files: [{ file: 'a', rules: [] }] }, 'names no rule that allowed the merge'],
    ]
    for (const [changes, message] of cases) {
      vi.mocked(logCheck).mockClear()
      expect(await refusal(changes)).toContain(message)
      // A refusal of the head's allowance is logged as not recorded; a check of another pull
      // request or head is not this pull request's decision and is not.
      const logged = vi.mocked(logCheck).mock.calls
      expect(logged.length).toBe(message.includes('not --') ? 0 : 1)
      if (logged.length > 0) {
        expect(logged[0]).toEqual([
          '/state',
          expect.anything(),
          'merge-record',
          '2026-01-02T03:04:05Z',
          expect.any(Function),
          false,
        ])
      }
    }
  })
})
