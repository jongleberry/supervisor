import { describe, expect, it } from 'vitest'
import { parseDiffSurfaces } from '../src/pr/diff-surfaces.js'

function edit(...lines: string[]): string {
  const path = 'src/a.ts'
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,9 +1,9 @@\n${lines.join('\n')}\n`
}

const exportsOf = (...lines: string[]) => parseDiffSurfaces(edit(...lines)).exports

describe('declarator scan', () => {
  it('stops at a top-level semicolon', () => {
    expect(exportsOf('-export const a = 1; let b = 2, phantom = 3')).toEqual(['a'])
    expect(exportsOf('-export const a = { x: 1; y: 2 }, b = 2')).toEqual(['a', 'b'])
  })

  it('does not split a declarator on a comma inside generic arguments', () => {
    expect(exportsOf('-export const a = make<First, LegacyWidget, Last>(), b = 2')).toEqual([
      'a',
      'b',
    ])
    expect(
      exportsOf('-export const a: Map<string, number> = new Map(), b = () => 1, c = 3'),
    ).toEqual(['a', 'b', 'c'])
  })

  it('reads a declaration that spans several lines', () => {
    expect(
      exportsOf(
        '-export const a = 1,',
        '-  b = foo(',
        '-    1, 2',
        '-  ),',
        '-  c = 3',
        ' const d = 4',
      ),
    ).toEqual(['a', 'b', 'c'])
    expect(exportsOf('-export const a = `x', '-y, z = 1`, b = 2')).toEqual(['a', 'b'])
    expect(
      exportsOf('-export const a = 1,', '+export const a = 1,', '-  b = 2', '+  b = 2'),
    ).toEqual([])
    expect(exportsOf('-export const a = 1', '-  phantom = 2')).toEqual(['a'])
    // A destructured declarator has no single name to report.
    expect(exportsOf('-export const a = 1, [b] = c, d = 2')).toEqual(['a', 'd'])
  })

  it('does not read a regex literal as a comment', () => {
    expect(exportsOf('-export const slash = /\\//, legacy = 1;')).toEqual(['slash', 'legacy'])
    expect(exportsOf('-export const re = /[,"]/g, other = 1 // note, fake = 2')).toEqual([
      're',
      'other',
    ])
    expect(exportsOf('-export const a = 4 / 2, b = 6 / 3 // c, d = 1')).toEqual(['a', 'b'])
  })
})

describe('same-route rename', () => {
  it('reports a removed dynamic page renamed to a static one', () => {
    const rename = (from: string, to: string) =>
      parseDiffSurfaces(
        `diff --git a/${from} b/${to}\nsimilarity index 90%\nrename from ${from}\nrename to ${to}\n`,
      ).routes
    expect(rename('app/products/[id]/page.tsx', 'app/products/page.tsx')).toEqual(['/products'])
    expect(rename('app/(a)/products/page.tsx', 'app/(b)/products/page.tsx')).toEqual([])
  })
})
