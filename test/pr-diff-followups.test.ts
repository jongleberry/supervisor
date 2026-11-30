import { describe, expect, it } from 'vitest'
import { parseDiffHeader } from '../src/pr/diff-paths.js'
import { parseDiffSurfaces } from '../src/pr/diff-surfaces.js'
import { adviseSupersession, auditPr } from '../src/pr/pr-audit.js'
import { createFakeGh, okJson } from './helpers/pr.js'
import { fail, ok, REPO, world } from './helpers/pr-audit.js'

const edit = (lines: string[]) =>
  `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,9 +1,9 @@\n${lines.join('\n')}\n`

describe('diff headers with a path that holds " b/"', () => {
  it('splits an unchanged path at its middle', () => {
    expect(parseDiffHeader('a/src/a b/x.ts b/src/a b/x.ts')).toEqual({
      before: 'src/a b/x.ts',
      after: 'src/a b/x.ts',
    })
    expect(parseDiffHeader('a/p.ts b/q.ts')).toEqual({ before: 'p.ts', after: 'q.ts' })
    expect(parseDiffHeader('a/abc b/abcd')).toEqual({ before: 'abc', after: 'abcd' })
  })

  it('reads a deleted file and a rename from their own lines', () => {
    const gone = 'diff --git a/src/a b/x.ts b/src/a b/x.ts\ndeleted file mode 100644\n'
    expect(parseDiffSurfaces(gone).files).toEqual(['"src/a b/x.ts"'])
    const moved = [
      'diff --git a/old/a b/x.ts b/new/a b/y.ts',
      'rename from old/a b/x.ts',
      'rename to new/a b/y.ts',
      '',
    ].join('\n')
    expect(parseDiffSurfaces(moved, () => undefined).warnings).toEqual([])
  })
})

describe('exports', () => {
  it('reads every binding of a multi-declarator export', () => {
    const { exports } = parseDiffSurfaces(
      edit([
        "-export const a = 1, bb = fn(1, 2), cc = { x: 1, y: 2 }, dd: Type = [3, 4], ee = 'a, b'",
        '-export let ff = "q\\", gg", hh',
        '-export const ii = `x, jj`, kk = (1, 2),',
        '-export function ll(a, mm) {}',
        '-export const pp = 1,',
        '-export const nn = 1',
        '+export const nn = 1, oo = 2',
      ]),
    )
    expect(exports).toEqual(['a', 'bb', 'cc', 'dd', 'ee', 'ff', 'hh', 'ii', 'kk', 'll', 'pp'])
  })

  it('ignores trailing comments and reads declarators that have no initializer', () => {
    const { exports } = parseDiffSurfaces(
      edit([
        '-export const MAX_RETRIES = 5 // per minute, globally',
        "-export const q = 1, /* skip, me */ r = '// not, a comment'",
        '-export let first = 1, legacy, last = 2;',
        '-export let a = 1, b;',
      ]),
    )
    expect(exports).toEqual(['MAX_RETRIES', 'q', 'r', 'first', 'legacy', 'last', 'a', 'b'])
  })

  it('names `export * as alias` by its alias', () => {
    expect(
      parseDiffSurfaces(
        edit(['-export * as Alias from "./mod-dir/inner"', "-export * from './plain.js'"]),
      ).exports,
    ).toEqual(['Alias', 'plain'])
  })
})

describe('a rename that keeps its route', () => {
  const rename = (from: string, to: string) =>
    `diff --git a/${from} b/${to}\nrename from ${from}\nrename to ${to}\n`
  it('removes no route, while a rename to another route does', () => {
    const kept = parseDiffSurfaces(rename('app/(a)/billing/page.tsx', 'app/(b)/billing/page.tsx'))
    expect(kept.routes).toEqual([])
    const moved = parseDiffSurfaces(rename('app/billing/page.tsx', 'app/invoices/page.tsx'))
    expect(moved.routes).toEqual(['/billing'])
    const away = parseDiffSurfaces(rename('app/billing/page.tsx', 'lib/billing.ts'))
    expect(away.routes).toEqual(['/billing'])
  })
})

describe('package manifest reads', () => {
  it('encodes the manifest path and the ref in the contents call', async () => {
    const diff = 'diff --git a/pkg#1/package.json b/pkg#1/package.json\n@@ -1 +1 @@\n'
    const gh = world({ diff: ok(diff) })
    await auditPr(gh.run, REPO, 7, '')
    const reads = gh.calls.flatMap((c) => c.args.filter((a) => a.includes('/contents/')))
    expect(reads).toEqual([
      `repos/${REPO}/contents/pkg%231/package.json?ref=m1`,
      `repos/${REPO}/contents/pkg%231/package.json?ref=h1`,
    ])
  })

  it('warns, and removes no scripts, when a local read fails for another reason', async () => {
    const changed = ok('diff --git a/package.json b/package.json\n@@ -1 +1 @@\n')
    const run = (side: 'base' | 'head') =>
      createFakeGh((args) => {
        if (args[0] === 'diff') return changed
        if (args[0] === 'merge-base') return ok('abc123\n')
        if (args[0] === 'show') {
          const isBase = args[1] === 'abc123:package.json'
          return isBase === (side === 'base')
            ? fail('fatal: unable to read tree')
            : ok('{"scripts":{"legacy-task":"1"}}')
        }
        return okJson([{ number: 61, title: 'Fix legacy-task', url: 'u' }])
      }).run
    for (const side of ['head', 'base'] as const) {
      expect(await adviseSupersession(run(side), REPO, 'main', 'topic', '/work')).toEqual([
        'warning: Removed scripts of package.json were not checked: git show failed.',
      ])
    }
  })

  it('warns when reading the branch throws', async () => {
    const diff = ok('diff --git a/package.json b/package.json\n@@ -1 +1 @@\n')
    const throwing = createFakeGh((args) => {
      if (args[0] === 'merge-base') throw new Error('spawn failed')
      return diff
    })
    expect(await adviseSupersession(throwing.run, REPO, 'main', 'topic', '/work')).toEqual([
      'Supersession search failed: spawn failed',
    ])
  })
})
