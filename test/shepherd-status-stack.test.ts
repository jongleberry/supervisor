import { describe, expect, it, vi } from 'vitest'

const answers = vi.hoisted(() => ({ next: {} as Record<string, unknown> }))
const calls = vi.hoisted(() => ({ status: [] as unknown[] }))

vi.mock('pr-shepherd', () => ({
  createPrShepherd: () => ({
    status: async (input: unknown) => {
      calls.status.push(input)
      return answers.next
    },
  }),
}))

const { shepherdStatus } = await import('../src/cli/shepherd-status.js')

const PULL = 'example-org/example-repo#7'
const stack = { number: 3, size: 3, position: 1 }
const base = { pr: 7, repo: 'example-org/example-repo', headSha: 'abc', mergeStatus: 'CLEAN' }
const NOTE = 'PR #7 is layer 1 of 3 in native stack #3; do not run `gh pr merge` for this layer.'
const URL = 'https://example.test/pull/7'
const RUN = `Run \`pr-shepherd stack ${URL} --until-terminal --merge-through ${URL}\` to merge this layer and the unmerged layers below it, never a layer above it.`
const cancel = { ...base, action: 'cancel', reason: 'ready-delay-elapsed', log: 'CANCEL' }

describe('the pr-shepherd status of a native stack layer', () => {
  it('names the stack and the stack merge when the one-PR check holds the layer', async () => {
    answers.next = {
      ...base,
      action: 'triage',
      mergeRequirements: { stack },
      triage: { instructions: [NOTE, RUN] },
    }
    const answer = await shepherdStatus(PULL, '.')
    expect(answer.action).toBe('triage')
    expect(answer.log).toContain('native stack handoff: layer 1 of 3 in native stack #3')
    expect(answer.log).toContain('supervisor state merge-stack --pr example-org/example-repo#7')
    expect(answer.log).toContain("--always-human '<text>'")
    expect(answer.log).not.toContain('--merge-through')
    expect(answer.log).not.toContain('instructions')
    expect(calls.status.at(-1)).toMatchObject({ merge: true })
  })

  it('keeps an instruction that is not the stack routing, and drops the routing ones', async () => {
    answers.next = {
      ...base,
      action: 'triage',
      mergeRequirements: { stack },
      triage: {
        instructions: [NOTE, RUN, 'Rebase onto the new base first.'],
      },
    }
    const { log } = await shepherdStatus(PULL, '.')
    expect(log).toContain("pr-shepherd's instructions: Rebase onto the new base first.")
    expect(log).not.toContain('do not run')
  })

  it('counts an unblocked layer whose ready delay elapsed as ready, asking without merge', async () => {
    answers.next = { ...cancel, mergeRequirements: { stack } }
    expect(await shepherdStatus(PULL, '.', { stackMerge: true })).toEqual({
      action: 'cancel',
      stackReady: true,
      headSha: 'abc',
      log: expect.stringContaining('native stack layer'),
    })
    expect(calls.status.at(-1)).toEqual({ pr: PULL, merge: false, readyDelaySeconds: 0 })
  })

  it.each([
    ['a BLOCKED layer', { ...cancel, mergeStatus: 'BLOCKED', mergeRequirements: { stack } }],
    ['a PR outside a stack', { ...cancel, mergeRequirements: {} }],
    ['a PR with no merge requirements', cancel],
    ['another cancel reason', { ...cancel, reason: 'merged', mergeRequirements: { stack } }],
    [
      'a layer that is waiting',
      { ...base, action: 'wait', log: 'WAIT: ci', mergeRequirements: { stack } },
    ],
  ])('does not count %s as ready', async (_name, next) => {
    answers.next = next
    const answer = await shepherdStatus(PULL, '.', { stackMerge: true })
    expect(answer).not.toHaveProperty('stackReady')
  })

  it.each([
    ['in the merge queue', { mergeQueue: { enabled: true, inQueue: true } }],
    [
      'with an auto-merge request',
      {
        mergeQueue: { enabled: true, inQueue: false, autoMergeRequest: { mergeMethod: 'SQUASH' } },
      },
    ],
  ])('holds a layer %s that is otherwise ready', async (_name, extra) => {
    answers.next = { ...cancel, mergeRequirements: { stack }, ...extra }
    const answer = await shepherdStatus(PULL, '.', { stackMerge: true })
    expect(answer).not.toHaveProperty('stackReady')
    expect(answer.log).toContain('already active')
    expect(answer.activeMerge).toBe(true)
  })

  it('counts a layer ready when its auto-merge removal was acknowledged', async () => {
    answers.next = {
      ...cancel,
      mergeRequirements: { stack },
      mergeQueue: {
        enabled: true,
        inQueue: false,
        autoMergeRequest: { mergeMethod: 'SQUASH' },
        removalAcknowledged: true,
      },
    }
    expect(await shepherdStatus(PULL, '.', { stackMerge: true })).toMatchObject({
      stackReady: true,
    })
  })

  it('never marks a one-PR answer ready', async () => {
    answers.next = { ...cancel, mergeRequirements: { stack } }
    expect(await shepherdStatus(PULL, '.')).not.toHaveProperty('stackReady')
  })

  it("keeps pr-shepherd's log for a waiting stack layer next to the stack note", async () => {
    answers.next = { ...base, action: 'wait', log: 'WAIT: ci', mergeRequirements: { stack } }
    const answer = await shepherdStatus(PULL, '.', { stackMerge: true })
    expect(answer.log).toContain('WAIT: ci')
    // Not the one-PR stack refusal, so it carries no handoff cue and no merge-stack command.
    expect(answer.log).toContain('layer 1 of 3 in native stack #3')
    expect(answer.log).not.toContain('native stack handoff')
    expect(answer.log).not.toContain('merge-stack')
  })

  it.each([
    [
      'a stale-ancestry repair naming a merge-through branch',
      'Rebase fix-merge-through onto main.',
    ],
    ['a repair that mentions gh pr merge', 'Push, then run `gh pr merge` for this layer.'],
    ['no instruction at all', undefined],
  ])('does not hand off %s', async (_name, repair) => {
    const triage = repair ? { instructions: [repair] } : {}
    answers.next = { ...base, action: 'triage', mergeRequirements: { stack }, triage }
    const { log } = await shepherdStatus(PULL, '.')
    expect(log).not.toContain('native stack handoff')
    expect(log).not.toContain('merge-stack')
    if (repair) expect(log).toContain(`pr-shepherd's instructions: ${repair}`)
  })

  it('does not hand off when triage items sit next to the stack-routing note', async () => {
    const triage = { threads: [{ id: 'T1' }], instructions: [NOTE] }
    answers.next = { ...base, action: 'triage', mergeRequirements: { stack }, triage }
    const { log } = await shepherdStatus(PULL, '.')
    expect(log).toContain('review threads: T1')
    expect(log).not.toContain('native stack handoff')
    expect(log).not.toContain('merge-stack')
  })
})

describe('the reason of an escalation', () => {
  it('carries what pr-shepherd suggests, such as the checks that never reported', async () => {
    answers.next = {
      ...base,
      action: 'escalate',
      escalate: { suggestion: 'Required checks never reported: build, lint' },
    }
    const answer = await shepherdStatus(PULL, '.')
    expect(answer.action).toBe('escalate')
    expect(answer.log).toBe('pr-shepherd escalated: Required checks never reported: build, lint')
  })

  it('has no reason for an escalation whose suggestion is empty', async () => {
    answers.next = { ...base, action: 'escalate', escalate: { suggestion: '' } }
    expect((await shepherdStatus(PULL, '.')).log).toBeUndefined()
  })
})

describe('the reason of a held PR outside a stack', () => {
  it('carries the log, the triage items and the first instruction, shortened', async () => {
    const long = `Fix the thread.${' x'.repeat(200)}`
    answers.next = {
      ...base,
      action: 'triage',
      mergeRequirements: {},
      triage: { threads: [{ id: 'T1' }], instructions: [long, 'second'] },
    }
    const { log } = await shepherdStatus(PULL, '.')
    expect(log).toContain('triage items: review threads: T1')
    expect(log).toContain("pr-shepherd's instructions: Fix the thread.")
    expect(log).toContain('...')
    expect(log).not.toContain('second')
  })

  it('has no reason when pr-shepherd gave none', async () => {
    answers.next = { ...base, action: 'triage', triage: {} }
    expect((await shepherdStatus(PULL, '.')).log).toBeUndefined()
  })

  it('keeps a short instruction whole', async () => {
    answers.next = { ...base, action: 'triage', triage: { instructions: ['Resolve   it.'] } }
    expect((await shepherdStatus(PULL, '.')).log).toBe("pr-shepherd's instructions: Resolve it.")
  })
})
