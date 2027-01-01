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
})

describe('an export of several names', () => {
  it.each([
    ['export const { a, b: c, d = e, ...rest } = x', ['a', 'c', 'd', 'rest']],
    ['export let [a, , { b }] = y, c = 1', ['a', 'b', 'c']],
    ['export var [a = 1, ...b] = y', ['a', 'b']],
    ['export declare const a: number, b: string', ['a', 'b']],
  ])('has every name it declares: %s', (line, names) => {
    expect(exportsOf(`-${line}`)).toEqual(names)
  })

  it('is read when only a member of it is removed', () => {
    expect(exportsOf(' export const {', '-  a,', ' } = x')).toEqual(['a'])
    expect(exportsOf(' export const [', '-  a,', ' ] = x, b = 1,', '-  c = 2')).toEqual(['a', 'c'])
    expect(exportsOf(' export const first = 1, {', '-  a,', ' } = x')).toEqual(['a'])
  })

  it('has no name for a plain destructure or a key of an object literal', () => {
    expect(exportsOf(' const {', '-  a,', ' } = x')).toEqual([])
    expect(exportsOf(' export const a = {', '-  b: 1,', ' }')).toEqual([])
    expect(exportsOf(' export const { a } = {', '-  b: 1,', ' }')).toEqual([])
  })

  it('is read from the hunk header', () => {
    const diff = edit('-  a,').replace('@@ -1,9 +1,9 @@', '@@ -1,9 +1,9 @@ export const {')
    expect(parseDiffSurfaces(diff)).toMatchObject({ exports: ['a'], warnings: [] })
  })
})

describe('an export that ends outside the hunk', () => {
  it.each([
    ['export async function gone(', '  a: string,', ['gone']],
    ['export const gone = make(', '  1,', ['gone']],
    ['export const gone = 1,', '  b = make(', ['gone', 'b']],
    ['export let a, b: Foo<A, B> = make(', '  1,', ['a', 'b']],
    ['export type Gone =', "  | 'a' |", ['Gone']],
    ['export default class Gone extends Base<', '  A,', ['Gone']],
    ['export default function (', '  a,', []],
    ['export default connect(', '  a,', []],
  ])('has the name after its keywords: %s', (first, second, names) => {
    const surfaces = parseDiffSurfaces(edit(`-${first}`, ` ${second}`))
    expect(surfaces).toMatchObject({ exports: names, warnings: [] })
  })

  it('is a warning when its names cannot be read', () => {
    const warning = [expect.stringContaining('src/a.ts could not be read')]
    expect(parseDiffSurfaces(edit(' export const [', '-  a,')).warnings).toEqual(warning)
    expect(parseDiffSurfaces(edit('+export const [', '+  a,')).warnings).toEqual([])
  })

  it.each([
    ['a comment', [' * text', ' */', '-export const gone = 1'], ['gone']],
    ['an export list', ['-  a,', ' }', '-export const gone = 1'], ['gone']],
    [
      'cut exports',
      ['-export const a = fn({', '-export const b = 1', '-export function c() {'],
      ['a', 'b', 'c'],
    ],
  ])('is read below %s that the hunk cuts off', (_, lines, names) => {
    expect(parseDiffSurfaces(edit(...lines))).toMatchObject({ exports: names, warnings: [] })
  })

  it('is not code inside a template', () => {
    expect(exportsOf(' const source = `', '-export const a = 1', ' `')).toEqual([])
  })
})

describe('an export whose names are on unchanged lines', () => {
  it.each([
    ['a pattern', ['-export const {', '+const {', '   gone,', ' } = source'], ['gone']],
    ['a list made type-only', ['-export {', '+export type {', '   kept,', ' }'], []],
    ['two lists joined', [' export {', '   a,', '-}', '-export {', '   b,', ' }'], []],
  ])('follows the export line: %s', (_, lines, names) => {
    expect(parseDiffSurfaces(edit(...lines))).toMatchObject({ exports: names, warnings: [] })
  })

  it.each([
    ['names read', ['-export const {', '+const {', '   gone,', '   b,'], ['gone', 'b']],
    ['a name missing', ['-export const { gone:', '+const { gone:', ' ', ' '], []],
  ])('is a warning when the hunk cuts the pattern off: %s', (_, lines, names) => {
    const surfaces = parseDiffSurfaces(edit(...lines))
    expect(surfaces.exports).toEqual(names)
    expect(surfaces.warnings).toEqual([expect.stringContaining('src/a.ts could not be read')])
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
})
