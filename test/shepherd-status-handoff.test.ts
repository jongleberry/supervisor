import { describe, expect, it, vi } from 'vitest'

const answers = vi.hoisted(() => ({ next: {} as Record<string, unknown> }))

vi.mock('pr-shepherd', () => ({
  createPrShepherd: () => ({ status: async () => answers.next }),
}))

const { shepherdStatus } = await import('../src/cli/shepherd-status.js')

const PULL = 'example-org/example-repo#7'
const stack = { number: 3, size: 3, position: 1 }
const base = { pr: 7, repo: 'example-org/example-repo', headSha: 'abc', mergeStatus: 'CLEAN' }
const NOTE = 'PR #7 is layer 1 of 3 in native stack #3; do not run `gh pr merge` for this layer.'
const CUE = 'native stack handoff:'

describe('the structured stack handoff of a pr-shepherd answer', () => {
  it('is set, with the stack, layer and size, only for the one-PR stack refusal alone', async () => {
    const triage = { instructions: [NOTE] }
    answers.next = { ...base, action: 'triage', mergeRequirements: { stack }, triage }
    expect(await shepherdStatus(PULL, '.')).toMatchObject({
      stackHandoff: { stack: 3, layer: 1, of: 3 },
    })
  })

  it.each([
    ['a wait whose log names the cue', { action: 'wait', log: `WAIT: check ${CUE} build` }],
    ['a triage with a log that names the cue', { action: 'triage', log: `${CUE} x`, triage: {} }],
    [
      'a triage item next to the stack note',
      { action: 'triage', triage: { threads: [{ id: 'T1' }], instructions: [NOTE] } },
    ],
    ['a triage with another instruction', { action: 'triage', triage: { instructions: ['Fix.'] } }],
  ])('is not set for %s', async (_name, extra) => {
    answers.next = { ...base, mergeRequirements: { stack }, ...extra }
    expect(await shepherdStatus(PULL, '.')).not.toHaveProperty('stackHandoff')
  })
})
