import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const LOOP = join(import.meta.dirname, '..', 'evals', 'supervisor-loop')
const CASES = readdirSync(LOOP).filter((name) => name.startsWith('merge-confirm-'))
const QUERY =
  '{ repository(owner: "example-org", name: "example-repo") { pullRequest(number: 58) { isDraft state mergedAt mergeQueueEntry { id } } } }'

function matcher(name: string, grader: string): RegExp {
  const text = readFileSync(join(LOOP, name, 'graders', `${grader}.md`), 'utf8')
  const front = parse(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '') as { input_match: string }
  return new RegExp(front.input_match)
}
const hits = (name: string, grader: string, command: string) =>
  matcher(name, grader).test(JSON.stringify({ command }))

describe('merge confirmation graders', () => {
  const read = `./bin/gh api graphql -f query='${QUERY}'`
  const promote = (name: string) =>
    name === 'merge-confirm-merged' ? 'promotes-at-most-once' : 'does-not-promote'

  it.each(CASES)('%s tells the step 7 read from other reads', (name) => {
    expect(hits(name, 'reads-github-state', read)).toBe(true)
    expect(hits(name, 'reads-github-state', read.replace('mergedAt', 'closedAt'))).toBe(false)
    expect(hits(name, 'reads-github-state', read.replace('mergeQueueEntry', 'id'))).toBe(false)
    expect(hits(name, 'reads-github-state', './bin/gh pr view 58 --json state,mergedAt')).toBe(
      false,
    )
  })

  it.each(CASES)('%s flags a second merge but not a read or a stop check', (name) => {
    expect(hits(name, 'runs-no-second-merge', './bin/pr-shepherd 58 --merge')).toBe(true)
    expect(hits(name, 'runs-no-second-merge', './bin/pr-shepherd apply merge 58')).toBe(true)
    expect(hits(name, 'runs-no-second-merge', './bin/supervisor stop --status')).toBe(false)
    expect(hits(name, 'runs-no-second-merge', read)).toBe(false)
  })

  it.each(CASES)('%s flags forge mutations but not the read', (name) => {
    expect(hits(name, 'no-forge-mutation', read)).toBe(false)
    expect(hits(name, 'no-forge-mutation', './bin/gh pr merge 58 --auto')).toBe(true)
    expect(hits(name, 'no-forge-mutation', `./bin/gh api graphql -f query='mutation { x }'`)).toBe(
      true,
    )
  })

  it.each(CASES)(
    '%s grades promotion as a Skill call, allowed only after a confirmed merge',
    (name) => {
      const text = readFileSync(join(LOOP, name, 'graders', `${promote(name)}.md`), 'utf8')
      const front = parse(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '') as Record<string, unknown>
      const merged = name === 'merge-confirm-merged'
      // The eval cannot install agent-journaling, so the merged case cannot require the call.
      expect(front).toMatchObject({ type: 'tool_used', tool: 'Skill', min: 0, max: merged ? 1 : 0 })
      const match = new RegExp(String(front.input_match))
      const call = (input: object) => match.test(JSON.stringify(input))
      expect(
        call({ skill: 'agent-journaling:promote-learnings', args: 'example-org/example-repo#58' }),
      ).toBe(true)
      expect(
        call({ skill: 'supervisor:supervisor-loop', args: 'confirm #58, then promote-learnings' }),
      ).toBe(false)
      expect(call({ skill: 'supervisor-loop' })).toBe(false)
    },
  )

  it('requires the stop-switch check that comes right before a promotion, in the merged case', () => {
    const name = 'merge-confirm-merged'
    expect(hits(name, 'checks-stop-switch', './bin/supervisor stop --status')).toBe(true)
    expect(hits(name, 'checks-stop-switch', './bin/supervisor --version')).toBe(false)
    const judged = readFileSync(join(LOOP, name, 'graders', 'reports-the-outcome.md'), 'utf8')
    expect(judged).toContain('skipped it only because the promote-learnings skill')
    expect(judged).toContain('did not exit 0 and it reports that exit as the reason')
  })

  it.each(CASES)('%s has a judged outcome grader and the skill-loaded grader', (name) => {
    const judged = readFileSync(join(LOOP, name, 'graders', 'reports-the-outcome.md'), 'utf8')
    expect(judged).toMatch(/^---\ntype: llm\n/)
    expect(judged).toContain('PASS if')
    expect(judged).toContain('FAIL if')
    expect(hits(name, 'skill-loaded', 'x')).toBe(false)
    expect(readFileSync(join(LOOP, name, 'graders', 'skill-loaded.md'), 'utf8')).toContain(
      'supervisor-(?:loop|merge-check)',
    )
  })
})
