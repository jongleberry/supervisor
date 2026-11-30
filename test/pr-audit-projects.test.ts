import { describe, expect, it } from 'vitest'
import { auditPr, formatAudit } from '../src/pr/pr-audit.js'
import { createFakeGh, getFieldArg, okJson } from './helpers/pr.js'
import { fail, milestoneIssue, ok, REPO, world } from './helpers/pr-audit.js'

describe('project completion advisory', () => {
  const P = { id: 'P1', title: 'Board', closed: false, url: 'https://example.test/board' }
  const item = (number: number, state = 'OPEN', type = 'Issue') => ({
    content: {
      __typename: type,
      number,
      title: `Item ${number}`,
      url: 'u',
      state,
      repository: { nameWithOwner: REPO },
    },
  })
  const project = (...nodes: unknown[]) => okJson({ data: { node: { items: { nodes } } } })
  const base = { diff: ok('') }

  it('advises on the remaining items of an open project, without failing', async () => {
    const gh = world({
      ...base,
      issues: {
        '10': milestoneIssue('OPEN', null, [P, { ...P, id: 'P2', title: 'Old', closed: true }]),
      },
      project: project(
        item(10),
        item(11),
        item(12, 'CLOSED'),
        item(13, 'OPEN', 'PullRequest'),
        {},
        { content: null },
        { content: { __typename: 'Issue', number: 14, title: 'Item 14', state: 'OPEN' } },
      ),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.errors).toEqual([])
    expect(audit.advisories).toEqual([
      '#11 ("Item 11") is still open in project "Board" (https://example.test/board), which this change is nearly completing.',
      expect.stringContaining('#14 ("Item 14")'),
    ])
    expect(formatAudit({ ...audit, warnings: ['w'] })).toEqual([
      'Project completion advisory (non-blocking, no disposition required):',
      ...audit.advisories,
      'warning: w',
    ])
  })

  it('audits an issue in two projects once each, and skips big projects', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', null, [P, { ...P, id: 'P2', title: 'Second' }, P]) },
      project: project(item(11), item(12), item(13), item(14)),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.advisories).toEqual([])
    expect(gh.calls.filter((c) => getFieldArg(c.args, 'project'))).toHaveLength(2)
  })

  it('degrades a failed project query quietly, and a malformed one to nothing', async () => {
    const issues = { '10': milestoneIssue('OPEN', null, [P]) }
    expect(
      (await auditPr(world({ ...base, issues, project: fail('flaky') }).run, REPO, 7, 'Closes #10'))
        .advisories,
    ).toEqual([])
    expect(
      (await auditPr(world({ ...base, issues, project: okJson([]) }).run, REPO, 7, 'Closes #10'))
        .advisories,
    ).toEqual([])
  })

  it('collapses to one skip line without the project scope', async () => {
    const issues = { '10': milestoneIssue('OPEN', null, [P, { ...P, id: 'P2' }]) }
    for (const stderr of [
      'insufficient_scopes',
      'requires required scopes',
      "needs 'project' scope",
    ]) {
      const gh = world({ ...base, issues, project: fail(stderr) })
      const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
      expect(audit.advisories).toEqual([
        `Project completion audit skipped: gh api graphql exited 1: ${stderr}`,
      ])
      expect(gh.calls.filter((c) => getFieldArg(c.args, 'project'))).toHaveLength(1)
    }
  })

  it('skips the project audit when reading the issue lacks the scope', async () => {
    const run = createFakeGh((args) => {
      if (args.includes('Accept: application/vnd.github.diff')) return ok('')
      return fail('insufficient_scopes')
    }).run
    const audit = await auditPr(run, REPO, 7, 'Closes #10')
    expect(audit.advisories).toEqual([
      'Project completion audit skipped: gh api graphql exited 1: insufficient_scopes',
    ])
  })

  it('warns when the project response has no items', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', null, [P]) },
      project: okJson({ data: {} }),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.advisories).toEqual([])
    expect(audit.warnings).toEqual([expect.stringContaining('unexpected response')])
  })
})
