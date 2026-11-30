import { describe, expect, it } from 'vitest'
import { parseDispositions } from '../src/pr/issue-audit.js'
import { auditPr } from '../src/pr/pr-audit.js'
import { searchIssues } from '../src/pr/supersession.js'
import { createFakeGh, okJson } from './helpers/pr.js'
import { fail, M, milestoneIssue, ok, REPO, siblings, world } from './helpers/pr-audit.js'

describe('supersession search with a failing term', () => {
  it('keeps the hits of the other terms and warns about the failed one', async () => {
    const gh = createFakeGh((args) =>
      args[5] === 'alpha-term'
        ? fail('rate limited')
        : okJson([{ number: 5, title: 'T', url: 'u' }]),
    )
    const found = await searchIssues(gh.run, REPO, ['alpha-term', 'beta-term'])
    expect(found.hits).toEqual([{ number: 5, title: 'T', url: 'u', term: 'beta-term' }])
    expect(found.warnings).toEqual([
      expect.stringContaining('The open-issue search for "alpha-term" failed'),
    ])
  })

  it('still reports a hit from a later term through the audit', async () => {
    const diff = [
      'diff --git a/src/alpha-term.ts b/src/alpha-term.ts',
      'deleted file mode 100644',
      'diff --git a/src/beta-term.ts b/src/beta-term.ts',
      'deleted file mode 100644',
      '',
    ].join('\n')
    const gh = createFakeGh((args) => {
      if (args.includes('Accept: application/vnd.github.diff')) return ok(diff)
      if (args[0] === 'issue') {
        return args[5]!.includes('alpha-term')
          ? fail()
          : okJson([{ number: 9, title: 'T', url: 'u' }])
      }
      return okJson([])
    })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.errors).toHaveLength(1)
    expect(audit.warnings).toHaveLength(1)
  })
})

describe('Refs on a milestone sibling', () => {
  const issues = { '10': milestoneIssue('OPEN', M) }
  const body = 'Closes #10\n## Related issues\nRefs #11: shares the schema'
  const base = { diff: ok(''), issues, milestone: siblings(2) }

  it('needs an issue comment that names this PR', async () => {
    const none = world({ ...base, comments: () => okJson([]) })
    expect((await auditPr(none.run, REPO, 7, body)).errors).toHaveLength(1)
    const other = world({ ...base, comments: () => okJson([{ body: 'Refs #70' }, { body: null }]) })
    expect((await auditPr(other.run, REPO, 7, body)).errors).toHaveLength(1)
    const bare = world({ ...base, comments: () => okJson({}) })
    expect((await auditPr(bare.run, REPO, 7, body)).errors).toHaveLength(1)
    const named = world({
      ...base,
      comments: () => okJson([{ body: `see https://github.com/${REPO}/pull/7` }]),
    })
    expect((await auditPr(named.run, REPO, 7, body)).errors).toEqual([])
  })

  it('reads every page of comments, merged from the slurped pages', async () => {
    const pages = [[{ body: 'Refs #70' }], [{ body: 'later: Refs #7' }]]
    const gh = world({ ...base, comments: () => okJson(pages) })
    expect((await auditPr(gh.run, REPO, 7, body)).errors).toEqual([])
    const read = gh.calls.find((c) => c.args.join(' ').includes('/issues/11/comments'))!
    expect(read.args).toEqual(expect.arrayContaining(['--paginate', '--slurp']))
  })

  it('counts only references to this repository', async () => {
    const run = (text: string) =>
      auditPr(world({ ...base, comments: () => okJson([{ body: text }]) }).run, REPO, 7, body)
    for (const other of [
      'see other-org/example-repo#7',
      'https://github.com/other-org/example-repo/pull/7',
      'xexample-org/example-repo#7',
    ]) {
      expect((await run(other)).errors, other).toHaveLength(1)
    }
    expect((await run('Refs #7 here')).errors).toEqual([])
    expect((await run(`/${REPO}/pull/7`)).errors).toEqual([])
    expect((await run(`${REPO.toUpperCase()}#7`)).errors).toEqual([])
  })

  it('does not count a bare number on a sibling in another repository', async () => {
    const other = 'other-org/other'
    const text = `Closes ${other}#10\n## Related issues\nRefs ${other}#11: shares the schema`
    const run = (comment: string) =>
      auditPr(world({ ...base, comments: () => okJson([{ body: comment }]) }).run, REPO, 7, text)
    expect((await run('Refs #7')).errors).toHaveLength(1)
    expect((await run(`Refs ${REPO}#7`)).errors).toEqual([])
  })

  it('warns and keeps the error when the comments cannot be read', async () => {
    const gh = world({ ...base, comments: () => fail('boom') })
    const audit = await auditPr(gh.run, REPO, 7, body)
    expect(audit.errors).toHaveLength(1)
    expect(audit.warnings).toEqual([expect.stringContaining('Comments of')])
  })

  it('does not read comments for a keep-open marker', async () => {
    const gh = world(base)
    const marker = 'Closes #10\n<!-- issue-audit: keep-open #11 because unrelated: later -->'
    expect((await auditPr(gh.run, REPO, 7, marker)).errors).toEqual([])
    expect(gh.calls.some((c) => c.args.join(' ').includes('/comments'))).toBe(false)
  })
})

describe('issue-audit parsing', () => {
  it('hides a reference inside a multi-backtick span that holds a backtick', () => {
    for (const text of ['``Closes #5 ` x``', '`a` ``Closes #5 ` x`` `b`']) {
      expect(parseDispositions(text, 'o/r').closes.size, text).toBe(0)
    }
    expect([...parseDispositions('`a` and Closes #5 `b`', 'o/r').closes]).toEqual(['o/r#5'])
  })

  it('hides a reference inside an inline code span that runs across lines', () => {
    expect(parseDispositions('see `code\nCloses #5\nmore` end', 'o/r').closes.size).toBe(0)
    expect(parseDispositions('``a `\nCloses #5``', 'o/r').closes.size).toBe(0)
    // A blank line ends the paragraph, so a lone backtick does not hide the next paragraph.
    expect([...parseDispositions('a ` b\n\nCloses #5\n\nc ` d', 'o/r').closes]).toEqual(['o/r#5'])
  })

  it('does not take a left-behind Refs introducer as the explanation', () => {
    const refs = (line: string) => [...parseDispositions(`## Related issues\n${line}`, 'o/r').refs]
    expect(refs('Refs #11, Refs #12')).toEqual([])
    expect(refs('Part of #11; refs #12 -')).toEqual([])
  })
})
