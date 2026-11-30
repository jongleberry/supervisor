import { describe, expect, it } from 'vitest'
import { parseDiffSurfaces } from '../src/pr/diff-surfaces.js'

function edit(...lines: string[]): string {
  return `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,9 +1,9 @@\n${lines.join('\n')}\n`
}

const exportsOf = (...lines: string[]) => parseDiffSurfaces(edit(...lines)).exports

const rename = (from: string, to: string) =>
  parseDiffSurfaces(`diff --git a/${from} b/${to}\nrename from ${from}\nrename to ${to}\n`).routes

describe('declarator review fixes', () => {
  it('reads a string that continues onto a line holding a URL, not a comment', () => {
    expect(exportsOf('-export const a = `see', '-https://example.com`, legacy = 1')).toEqual([
      'a',
      'legacy',
    ])
    expect(exportsOf('-export const a = `x', '-y \\` z', '-w`, b = 1')).toEqual(['a', 'b'])
    expect(exportsOf('-export const a = `x', '-still inside, c = 2')).toEqual(['a'])
  })

  it('treats a rename that only changes a dynamic segment name as the same route', () => {
    expect(rename('app/x/[a]/page.tsx', 'app/x/[b]/page.tsx')).toEqual([])
    expect(rename('app/x/[a]/page.tsx', 'app/x/page.tsx')).toEqual(['/x'])
    expect(rename('app/x/[a]/page.tsx', 'app/x/[...a]/page.tsx')).toEqual(['/x'])
    expect(rename('app/x/[...a]/page.tsx', 'app/x/[[...a]]/page.tsx')).toEqual(['/x'])
    expect(rename('app/x/[...a]/page.tsx', 'app/x/[...b]/page.tsx')).toEqual([])
    expect(rename('app/x/[[...a]]/page.tsx', 'app/x/[[...b]]/page.tsx')).toEqual([])
  })

  it('seeds the declarator list from the hunk header context', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -6,5 +6,4 @@ export const x1 = 1,',
      '   x2 = 2,',
      '   x3 = 3,',
      '   x4 = 4,',
      '-  x5 = 5,',
      '   x6 = 6',
      '',
    ].join('\n')
    expect(parseDiffSurfaces(diff).exports).toEqual(['x5'])
  })

  it('warns about a destructured declarator it could not read', () => {
    const { exports, warnings } = parseDiffSurfaces(
      edit('-export const a = 1, { b } = x, [c] = y, d = 2'),
    )
    expect(exports).toEqual(['a', 'd'])
    expect(warnings).toEqual([expect.stringContaining('src/a.ts could not be read')])
    expect(parseDiffSurfaces(edit('+export const a = 1, { b } = x')).warnings).toEqual([])
  })
})
