import { describe, expect, it } from 'vitest'
import { auditPr } from '../src/pr/pr-audit.js'
import { readIssueTaxonomy } from '../src/pr/taxonomy.js'
import { okJson } from './helpers/pr.js'
import {
  DELETE_DIFF,
  fail,
  M,
  milestoneIssue,
  ok,
  REPO,
  siblings,
  world,
} from './helpers/pr-audit.js'

const base = { diff: ok('') }
const PACKAGE_DIFF = 'diff --git a/package.json b/package.json\n@@ -1 +1 @@\n'

describe('a token without the project scope', () => {
  const P = { id: 'P1', title: 'Board', closed: false, url: 'https://example.test/board' }

  it('still blocks on a milestone completion and skips only the project audit', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M, [P]) },
      milestone: siblings(2),
      projectItems: fail('your token has not been granted the required scopes: read:project'),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.errors.map((e) => e.rule)).toEqual(['milestone-completion'])
    expect(audit.errors[0]!.message).toContain('#11 ("Sibling 1") is an open sibling')
    expect(audit.advisories).toEqual([
      'Project completion audit skipped: gh api graphql exited 1: your token has not been granted the required scopes: read:project',
    ])
  })

  it('keeps a failed project read of another kind as a warning, and the milestone check', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M, [P]) },
      milestone: siblings(2),
      projectItems: fail('flaky'),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.errors).toHaveLength(1)
    expect(audit.advisories).toEqual([])
    expect(audit.warnings).toEqual([
      `Project completion check failed for ${REPO}#10: gh api graphql exited 1: flaky`,
    ])
  })

  it('keeps the open milestone and warns when the project read fails', async () => {
    const gh = world({
      issues: { '10': milestoneIssue('OPEN', M, [P]) },
      projectItems: fail('flaky'),
    })
    await expect(readIssueTaxonomy(gh.run, REPO, 10)).resolves.toEqual({
      milestone: { number: M.number, title: M.title },
      projects: [],
      warnings: [expect.stringContaining('flaky')],
    })
  })
})

describe('failed reads are warnings', () => {
  it('warns when a milestone query fails', async () => {
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', M) },
      milestone: fail('rate limited'),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.errors).toEqual([])
    expect(audit.warnings).toEqual([
      `Milestone completion check failed for "Ship it": gh api repos/${REPO}/issues exited 1: rate limited`,
    ])
  })

  it('warns when a closing issue cannot be read', async () => {
    const gh = world({ ...base })
    const audit = await auditPr(gh.run, REPO, 7, `Closes #404`)
    expect(audit.errors).toEqual([])
    expect(audit.warnings).toEqual([
      `Closing issue ${REPO}#404 could not be read: Issue ${REPO}#404 was not found.`,
    ])
  })

  it('warns when a project items query fails for another reason than the scope', async () => {
    const P = { id: 'P1', title: 'Board', closed: false, url: 'u' }
    const gh = world({
      ...base,
      issues: { '10': milestoneIssue('OPEN', null, [P]) },
      project: fail('flaky'),
    })
    const audit = await auditPr(gh.run, REPO, 7, 'Closes #10')
    expect(audit.advisories).toEqual([])
    expect(audit.warnings).toEqual([
      'Project completion check failed for "Board": gh api graphql exited 1: flaky',
    ])
  })
})

describe('package manifest reads', () => {
  const search = okJson([{ number: 61, title: 'Fix legacy-task', url: 'u' }])
  const notFound = fail('gh: Not Found (HTTP 404)')
  const flaky = fail('HTTP 502: bad gateway')

  it('treats a manifest missing at the base as having no scripts', async () => {
    const gh = world({
      diff: ok(PACKAGE_DIFF),
      search,
      contents: (ref) => (ref === 'm1' ? notFound : undefined),
    })
    expect(await auditPr(gh.run, REPO, 7, '')).toEqual({ errors: [], advisories: [], warnings: [] })
    expect(gh.calls.some((c) => c.args[0] === 'issue')).toBe(false)
  })

  it.each([
    ['head', 'h1'],
    ['merge base', 'm1'],
  ])('skips the scripts and warns on a transient failure at the %s', async (_label, ref) => {
    const gh = world({
      diff: ok(PACKAGE_DIFF),
      search,
      contents: (at) => (at === ref ? flaky : undefined),
    })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.errors).toEqual([])
    expect(audit.warnings).toEqual([
      'Removed scripts of package.json were not checked: gh api contents exited 1: HTTP 502: bad gateway',
    ])
    expect(gh.calls.some((c) => c.args[0] === 'issue')).toBe(false)
  })

  it('keeps the other surfaces searched when the PR refs cannot be read', async () => {
    const gh = world({
      diff: ok(DELETE_DIFF + PACKAGE_DIFF),
      search,
      refs: fail('HTTP 502: bad gateway'),
    })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.warnings).toEqual([
      'Removed scripts were not checked: gh api pull refs exited 1: HTTP 502: bad gateway',
    ])
    expect(audit.errors.map((e) => e.rule)).toEqual(['issue-supersession'])
    expect(gh.calls.some((c) => c.args[0] === 'issue')).toBe(true)
  })

  it('reads the base side at the merge base, not the base branch tip', async () => {
    const gh = world({
      diff: ok(PACKAGE_DIFF),
      search,
      contents: (ref) =>
        ref === 'b1' ? ok('{"scripts":{"keep":"1","legacy-task":"2","gained":"3"}}') : undefined,
    })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.warnings).toEqual([])
    const search_ = gh.calls.find((c) => c.args[0] === 'issue')!.args.join(' ')
    expect(search_).toContain('legacy-task')
    expect(search_).not.toContain('gained')
    expect(gh.calls.some((c) => c.args.some((a) => a.endsWith('ref=b1')))).toBe(false)
  })

  it.each([
    ['head', 'h1'],
    ['merge base', 'm1'],
  ])('skips the scripts and warns when the manifest at the %s is not JSON', async (_l, ref) => {
    const gh = world({
      diff: ok(PACKAGE_DIFF),
      search,
      contents: (at) => (at === ref ? ok('{ not json') : undefined),
    })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.errors).toEqual([])
    expect(audit.warnings).toHaveLength(1)
    expect(audit.warnings[0]).toContain('Removed scripts of package.json were not checked')
    expect(gh.calls.some((c) => c.args[0] === 'issue')).toBe(false)
  })

  it('treats a manifest deleted at the head as removing every script', async () => {
    const gh = world({
      diff: ok(PACKAGE_DIFF),
      search,
      contents: (ref) => (ref === 'h1' ? notFound : undefined),
    })
    await auditPr(gh.run, REPO, 7, '')
    const terms = gh.calls
      .filter((c) => c.args[0] === 'issue')
      .map((c) => c.args.join(' '))
      .join('\n')
    expect(terms).toContain('keep')
    expect(terms).toContain('legacy-task')
  })
})
