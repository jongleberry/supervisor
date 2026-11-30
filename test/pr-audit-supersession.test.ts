import { describe, expect, it } from 'vitest'
import { adviseSupersession, auditPr } from '../src/pr/pr-audit.js'
import { parseDispositions } from '../src/pr/issue-audit.js'
import { OVERSIZED_WARNING } from '../src/pr/supersession.js'
import { createFakeGh, okJson } from './helpers/pr.js'
import { DELETE_DIFF, fail, ok, REPO, world } from './helpers/pr-audit.js'

describe('supersession audit', () => {
  it('reports an undispositioned hit and clears on a close or a valid marker', async () => {
    const gh = world({ diff: ok(DELETE_DIFF) })
    const audit = await auditPr(gh.run, REPO, 7, '## Problem\n')
    expect(audit.errors).toEqual([
      {
        rule: 'issue-supersession',
        message: `#50 ("Add legacyWidget") matches removed surface ""src/legacy-widget.ts"" and may be superseded by this PR. Add "Closes #50" if this PR resolves it, or <!-- issue-audit: keep-open #50 because <classification>: <reason> --> if it should stay open.`,
      },
    ])
    const closed = await auditPr(gh.run, REPO, 7, `Closes ${REPO}#50`)
    expect(closed.errors).toEqual([])
    const marker = '<!-- issue-audit: keep-open #50 because unrelated: different widget -->'
    expect((await auditPr(gh.run, REPO, 7, marker)).errors).toEqual([])
  })

  it('does not count invalid markers, other repositories or code spans', async () => {
    const gh = world({ diff: ok(DELETE_DIFF) })
    const bodies = [
      '<!-- issue-audit: keep-open #50 because bogus: reason -->',
      '<!-- issue-audit: keep-open #50 because unrelated:   -->',
      '<!-- issue-audit: keep-open other-org/other#50 because unrelated: reason -->',
      'Closes other-org/other#50',
      '`Closes #50`',
      '```\nCloses #50\n```',
    ]
    for (const body of bodies) {
      expect((await auditPr(gh.run, REPO, 7, body)).errors, body).toHaveLength(1)
    }
  })

  it('reads package scripts removed between base and head', async () => {
    const diff = 'diff --git a/package.json b/package.json\n@@ -1 +1 @@\n'
    const gh = world({
      diff: ok(diff),
      search: okJson([{ number: 61, title: 'Fix legacy-task', url: 'u' }, 'junk', { number: 'x' }]),
    })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.errors.map((e) => e.message)).toEqual([
      expect.stringContaining('#61 ("Fix legacy-task") matches removed surface "legacy-task"'),
    ])
  })

  it('warns, and reports no scripts removed, for an unreadable package.json', async () => {
    const diff = 'diff --git a/package.json b/package.json\n@@ -1 +1 @@\n'
    const run = createFakeGh((args) => {
      if (args.includes('Accept: application/vnd.github.diff')) return ok(diff)
      if (args.includes('--jq')) return okJson({ base: 'b1', head: 'h1' })
      return fail()
    }).run
    expect(await auditPr(run, REPO, 7, '')).toEqual({
      errors: [],
      advisories: [],
      warnings: [
        'Removed scripts of package.json were not checked: gh api contents exited 1: boom',
      ],
    })
  })

  it('falls back to files metadata for an oversized diff and warns', async () => {
    const files = [
      {
        filename: 'src/legacy-widget.ts',
        status: 'removed',
        patch: '-export function legacyWidget() {}',
      },
      { filename: 'new.ts', previous_filename: 'old-thing.ts', status: 'renamed' },
      { filename: 'big.ts', status: 'modified' },
    ]
    const gh = world({ files: ok(files.map((f) => JSON.stringify(f)).join('\n')) })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.warnings).toEqual([OVERSIZED_WARNING])
    expect(audit.errors).toHaveLength(1)
  })

  it('ignores a search result that is not a list', async () => {
    const gh = world({ diff: ok(DELETE_DIFF), search: okJson({}) })
    expect((await auditPr(gh.run, REPO, 7, '')).errors).toEqual([])
  })

  it('degrades a failed search to a warning and makes no calls without terms', async () => {
    const searchFail = await auditPr(
      world({ diff: ok(DELETE_DIFF), search: fail('rate') }).run,
      REPO,
      7,
      '',
    )
    expect(searchFail.errors).toEqual([])
    expect(searchFail.warnings[0]).toContain(
      'search for ""src/legacy-widget.ts"" failed: gh issue list exited 1',
    )
    const none = world({ diff: ok('') })
    await auditPr(none.run, REPO, 7, '')
    expect(none.calls.some((c) => c.args[0] === 'issue')).toBe(false)
    const badFiles = world({ files: fail('nope') })
    expect((await auditPr(badFiles.run, REPO, 7, '')).warnings[0]).toContain(
      'Supersession search failed',
    )
  })

  it('rethrows a non-gh failure reading the diff as a warning', async () => {
    const run = async () => {
      throw new Error('spawn failed')
    }
    expect((await auditPr(run, REPO, 7, '')).warnings).toEqual([
      'Supersession search failed: spawn failed',
    ])
  })
})

describe('create-time advisory', () => {
  it('lists related open issues from the local branch diff', async () => {
    const gh = createFakeGh((args) =>
      args[0] === 'diff'
        ? ok(DELETE_DIFF)
        : okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }]),
    )
    expect(await adviseSupersession(gh.run, REPO, 'main', 'topic', '/work')).toEqual([
      'Advisory: found potentially related open issues — check if any should appear under "## Related issues":',
      '  #50: Add legacyWidget',
    ])
    expect(gh.calls[0]).toEqual({ command: 'git', args: ['diff', 'main...topic'] })
  })

  it('searches for package scripts the branch removes from the local manifests', async () => {
    const manifest = (scripts: Record<string, string>) => ok(JSON.stringify({ scripts }))
    const gh = createFakeGh((args) => {
      if (args[0] === 'diff') return ok('diff --git a/package.json b/package.json\n@@ -1 +1 @@\n')
      if (args[0] === 'merge-base') return ok('abc123\n')
      if (args[0] === 'show') {
        return args[1] === 'abc123:package.json'
          ? manifest({ keep: '1', 'legacy-task': '2' })
          : manifest({ keep: '1' })
      }
      return okJson([{ number: 61, title: 'Fix legacy-task', url: 'u' }])
    })
    expect(await adviseSupersession(gh.run, REPO, 'main', 'topic', '/work')).toContain(
      '  #61: Fix legacy-task',
    )
    expect(gh.calls.find((c) => c.args[0] === 'merge-base')?.args).toEqual([
      'merge-base',
      'main',
      'topic',
    ])
    expect(gh.calls.find((c) => c.args.includes('legacy-task'))?.args).toContain('legacy-task')
  })

  it('skips the scripts when the merge base or a manifest cannot be read', async () => {
    const diff = ok('diff --git a/package.json b/package.json\n@@ -1 +1 @@\n')
    const noBase = createFakeGh((args) => (args[0] === 'diff' ? diff : fail()))
    expect(await adviseSupersession(noBase.run, REPO, 'main', 'topic', '/work')).toEqual([])
    const noFile = createFakeGh((args) => {
      if (args[0] === 'diff') return diff
      return args[0] === 'merge-base' ? ok('abc123\n') : fail()
    })
    expect(await adviseSupersession(noFile.run, REPO, 'main', 'topic', '/work')).toEqual([
      'warning: Removed scripts of package.json were not checked: git show failed.',
    ])
    expect(noFile.calls.some((c) => c.args[0] === 'issue')).toBe(false)
  })

  it('stays quiet without hits or a diff, and warns when the search throws', async () => {
    const quiet = createFakeGh((args) => (args[0] === 'diff' ? ok(DELETE_DIFF) : okJson([])))
    expect(await adviseSupersession(quiet.run, REPO, 'main', 'topic', '/work')).toEqual([])
    const noDiff = createFakeGh(() => fail())
    expect(await adviseSupersession(noDiff.run, REPO, 'main', 'topic', '/work')).toEqual([
      'Supersession search failed: git diff exited 1',
    ])
    const broken = createFakeGh((args) => (args[0] === 'diff' ? ok(DELETE_DIFF) : fail('rate')))
    expect((await adviseSupersession(broken.run, REPO, 'main', 'topic', '/work'))[0]).toContain(
      'search for ""src/legacy-widget.ts"" failed: gh issue list exited 1',
    )
  })
})

describe('parseDispositions', () => {
  it('keeps keep-open markers case-insensitive and multi-line', () => {
    const d = parseDispositions(
      '<!-- Issue-Audit: keep-open #5 because Unrelated:\n  spans lines\n-->',
      REPO,
    )
    expect([...d.keepOpen]).toEqual([`${REPO}#5`])
  })
})
