import { describe, expect, it } from 'vitest'
import { auditPr } from '../src/pr/pr-audit.js'
import type { ProcessResult } from '../src/state/process.js'
import { okJson } from './helpers/pr.js'
import { fail, M, milestoneIssue, ok, REPO, siblings, world } from './helpers/pr-audit.js'

describe('milestone completion audit', () => {
  const body = `Closes #10`
  const base = { diff: ok('') }

  it('reports siblings at remainder 3 and clears each disposition', async () => {
    const issues = { '10': milestoneIssue('OPEN', M) }
    const gh = world({ ...base, issues, milestone: siblings(4) })
    const audit = await auditPr(gh.run, REPO, 7, body)
    expect(audit.errors).toHaveLength(3)
    expect(audit.errors[0]).toEqual({
      rule: 'milestone-completion',
      message:
        '#11 ("Sibling 1") is an open sibling in milestone "Ship it", which this PR is completing (≤ 3 issues remain). Add "Closes #11", "Refs #11" with an explanation and issue comment, or <!-- issue-audit: keep-open #11 because <classification>: <reason> --> if it should stay open.',
    })
    const dispositioned = [
      body,
      'Closes #11',
      '## Related issues\n\nRefs #11: shares the schema\nPart of example-org/example-repo#12\n  continues in the follow-up',
      '<!-- issue-audit: keep-open #11 because evidence-gated: waiting -->',
      '<!-- issue-audit: keep-open #12 because locally-actionable: later -->\nCloses #13',
    ].join('\n')
    expect((await auditPr(gh.run, REPO, 7, dispositioned)).errors).toEqual([])
  })

  it('applies a configured limit to the milestone and the project advisory', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M) },
      milestone: siblings(5),
    })
    expect((await auditPr(gh.run, REPO, 7, body)).errors).toEqual([])
    const audit = await auditPr(gh.run, REPO, 7, body, undefined, 4)
    expect(audit.errors).toHaveLength(4)
    expect(audit.errors[0]!.message).toContain('(≤ 4 issues remain)')
  })

  it('requires an explanation after Refs and Part of', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M) },
      milestone: siblings(4),
    })
    const bare = [
      '## Related issues',
      'Refs #11',
      'Part of #12 -',
      '- Refs #13',
      '- Refs #13 (  ).',
      '  - nested bullet',
      '',
      'Refs #11',
      '- other bullet',
      'Refs #12',
    ].join('\n')
    expect((await auditPr(gh.run, REPO, 7, `${body}\n${bare}`)).errors).toHaveLength(3)
    const explained =
      '## Related issues\nRefs #11 shares code\n- Refs #12\n  because of #12\nPart of #13\n  ...\n  see notes'
    expect((await auditPr(gh.run, REPO, 7, `${body}\n${explained}`)).errors).toEqual([])
  })

  it('ignores refs outside the related issues section, comments and code', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M) },
      milestone: siblings(2),
    })
    const text = `${body}\nRefs #11\n## Related issues\n\`Refs #11\`\n<!-- Refs #11 -->\n## Other\nRefs #11`
    expect((await auditPr(gh.run, REPO, 7, text)).errors).toHaveLength(1)
  })

  it('reports nothing for zero remaining, many remaining, no milestone or a closed milestone', async () => {
    const run = (issue: Record<string, unknown>, milestone: ProcessResult) =>
      world({ ...base, issues: { '10': issue }, milestone }).run
    const cases: Array<[string, ProcessResult]> = [
      ['open milestone, none left', okJson([{ number: 10, title: 'self' }])],
      ['too many left', siblings(5)],
      ['non-array', okJson({})],
    ]
    for (const [label, milestone] of cases) {
      expect(
        (await auditPr(run(milestoneIssue('OPEN', M), milestone), REPO, 7, body)).errors,
        label,
      ).toEqual([])
    }
    const left = siblings(2)
    expect((await auditPr(run(milestoneIssue('OPEN', null), left), REPO, 7, body)).errors).toEqual(
      [],
    )
    expect(
      (await auditPr(run(milestoneIssue('OPEN', { ...M, state: 'CLOSED' }), left), REPO, 7, body))
        .errors,
    ).toEqual([])
    expect((await auditPr(run(milestoneIssue('CLOSED', M), left), REPO, 7, body)).errors).toEqual(
      [],
    )
    expect((await auditPr(run(milestoneIssue('OPEN', M), fail()), REPO, 7, body)).errors).toEqual(
      [],
    )
  })

  it('writes a sibling in another repository fully qualified, and skips unresolved issues', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M) },
      milestone: siblings(2),
    })
    const audit = await auditPr(gh.run, REPO, 7, `Closes other-org/other#10\nCloses #404`)
    expect(audit.errors[0]!.message).toContain(
      'Add "Closes other-org/other#11", "Refs other-org/other#11"',
    )
    expect(audit.errors[0]!.message).toContain('keep-open other-org/other#11 because')
  })

  it('treats a key naming the audited repository like a bare number', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M) },
      milestone: siblings(2),
    })
    const audit = await auditPr(
      gh.run,
      REPO,
      7,
      `Closes ${REPO.toUpperCase()}#10\n## Related issues\nRefs ${REPO}#11 - same area`,
    )
    expect(audit.errors).toHaveLength(0)
  })

  it('warns instead of auditing a full milestone list or an unexpected response', async () => {
    const issues = { '10': milestoneIssue('OPEN', M) }
    const full = await auditPr(
      world({ ...base, issues, milestone: siblings(100) }).run,
      REPO,
      7,
      body,
      undefined,
      150,
    )
    expect(full.errors).toEqual([])
    expect(full.warnings).toEqual([expect.stringContaining('too many open issues')])
    const odd = await auditPr(world({ ...base, issues, milestone: okJson({}) }).run, REPO, 7, body)
    expect(odd.warnings).toEqual([expect.stringContaining('unexpected response')])
  })

  it('looks a milestone up by number, so an all-digit title is not a number lookup', async () => {
    const issues = { '10': milestoneIssue('OPEN', { number: 5, title: '2024', state: 'OPEN' }) }
    const pr = { number: 99, title: 'A pull request', pull_request: {} }
    const gh = world({
      ...base,
      issues,
      milestone: okJson([...JSON.parse(siblings(2).stdout), pr]),
    })
    const audit = await auditPr(gh.run, REPO, 7, body)
    expect(audit.errors).toHaveLength(1)
    const call = gh.calls.find((c) => c.args[1]?.includes('/issues?milestone='))
    expect(call?.args[1]).toBe(`repos/${REPO}/issues?milestone=5&state=open&per_page=100`)
  })
})
