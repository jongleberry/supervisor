import { describe, expect, it } from 'vitest'
import { parseDiffSurfaces } from '../src/pr/diff-surfaces.js'

function edit(...lines: string[]): string {
  return `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,9 +1,9 @@\n${lines.join('\n')}\n`
}

const exportsOf = (...lines: string[]) => parseDiffSurfaces(edit(...lines)).exports

const rename = (from: string, to: string) =>
  parseDiffSurfaces(`diff --git a/${from} b/${to}\nrename from ${from}\nrename to ${to}\n`).routes

describe('declarator approval fixes', () => {
  it('reads a regex literal after an arrow as an expression start', () => {
    expect(exportsOf('-export const a = () => /\\//, legacy = 1')).toEqual(['a', 'legacy'])
    expect(exportsOf('-export const a = (x) =>\t/[,"]/g, b = 2')).toEqual(['a', 'b'])
  })

  it('carries an open generic onto the next line', () => {
    expect(exportsOf('-export const a = make<First,', '-  Second>(), legacy = 1')).toEqual([
      'a',
      'legacy',
    ])
  })

  it('warns about a removed leading destructure', () => {
    for (const line of ['export const { a, b } = x', 'export let [a] = y, c = 1']) {
      const { exports, warnings } = parseDiffSurfaces(edit(`-${line}`))
      expect(exports, line).toEqual(line.endsWith('c = 1') ? ['c'] : [])
      expect(warnings, line).toEqual([expect.stringContaining('src/a.ts could not be read')])
    }
    const open = parseDiffSurfaces(edit('-export const {', '-  a,', '-} = x, b = 1'))
    expect(open.exports).toEqual(['b'])
    expect(open.warnings).toHaveLength(1)
  })
})

describe('destructure with a context opener', () => {
  const warningsOf = (...lines: string[]) => parseDiffSurfaces(edit(...lines)).warnings

  it('warns when only a member of an exported destructure is removed', () => {
    expect(warningsOf(' export const {', '-  a,', ' } = x')).toEqual([
      expect.stringContaining('src/a.ts could not be read'),
    ])
    expect(warningsOf(' export const [', '-  a,', ' ] = x, b = 1', '-  c = 2')).toHaveLength(1)
  })

  it('does not warn for a plain destructure, an object literal or a closed pattern', () => {
    expect(warningsOf(' const {', '-  a,', ' } = x')).toEqual([])
    expect(warningsOf(' export const a = {', '-  b: 1,', ' }')).toEqual([])
    expect(warningsOf(' export const { a } = x, b = 1,', '-  c = 2')).toEqual([])
  })

  it('tracks the pattern by its own brackets, not an object-literal initializer', () => {
    expect(warningsOf(' export const { a } = {', '-  b: 1,', ' }')).toEqual([])
    expect(warningsOf(' export const { a = (1, 2) } = {', '-  b: 1,', ' }')).toEqual([])
    expect(warningsOf(' export const {', '-  a: { c },', ' } = {', '-  b: 1,', ' }')).toHaveLength(
      1,
    )
  })

  it('warns for a destructure that follows a top-level comma', () => {
    expect(warningsOf(' export const first = 1, {', '-  a,', ' } = x')).toEqual([
      expect.stringContaining('src/a.ts could not be read'),
    ])
    expect(warningsOf(' export const first = 1, [', '-  a,', ' ] = x')).toHaveLength(1)
  })

  it('reads the opener from the hunk header', () => {
    const diff = edit('-  a,').replace('@@ -1,9 +1,9 @@', '@@ -1,9 +1,9 @@ export const {')
    expect(parseDiffSurfaces(diff).warnings).toHaveLength(1)
  })
})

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
