import { describe, expect, it } from 'vitest'
import { isInertFile } from '../src/diffcheck/inert-paths.js'
import { parseDiff, sectionsOf } from '../src/diffcheck/parse.js'
import { isProtectedPath } from '../src/diffcheck/protected.js'
import { diffOf } from './helpers/diff.js'

describe('the header of a file', () => {
  it.each([
    ['diff --git a/x y.ts b/x y.ts', ['x y.ts', 'x y.ts']],
    ['diff --git "a/caf\\303\\251 b/c.ts" b/c.ts', ['café b/c.ts', 'c.ts']],
    ['diff --git a/c.ts "b/caf\\303\\251.ts"', ['c.ts', 'café.ts']],
    ['diff --git "a/x\\" b/y" "b/x\\" b/y"', ['x" b/y', 'x" b/y']],
  ])('reads %s', (header, paths) => {
    const [file] = parseDiff(header)
    expect([file!.oldPath, file!.path]).toEqual(paths)
  })

  it.each([
    'diff --git',
    'diff --git\r',
    'diff --git b/a',
    'diff --git a/a "b/a',
    'diff --git x/a b/a',
    'diff --git a/AGENTS.md b/AGENTS.md\r',
  ])('refuses %j, also after a file it can read', (line) => {
    expect(() => parseDiff(line)).toThrow('a file header that cannot be read')
    const first = 'diff --git a/REVIEW.md b/REVIEW.md\nold mode 100644\nnew mode 100755\n'
    expect(() => parseDiff(`${first}${line}\n--- a/n.txt\n+++ b/n.txt\n`)).toThrow(
      'a file header that cannot be read',
    )
  })

  it('splits a diff into the text of each file', () => {
    const [a, b] = [
      diffOf({ path: 'a.ts', lines: ['+x'] }),
      diffOf({ path: 'b.ts', lines: ['+y'] }),
    ]
    expect(sectionsOf(`From abc\n${a}${b}`)).toEqual([a, b])
  })
})

describe('a hostile line', () => {
  // Each would take a backtracking pattern 15 seconds or more, so one fails on the test timeout.
  const MANY = 300_000

  it('does not stall the parser', () => {
    const line = `diff --git a/a${' "b/a'.repeat(MANY)}`
    expect(() => parseDiff(line)).toThrow('a file header that cannot be read')
    expect(parseDiff(`diff --git a/a b/a\n+++ b/a${'\t'.repeat(MANY)}\r`)[0]!.path).toBe('a')
  })

  it('does not stall a path check', () => {
    const path = `${'tests/'.repeat(MANY)}a`
    expect(isInertFile({ path, oldPath: path, status: 'modified', lines: [] })).toBe(false)
    expect(isProtectedPath(`a${'/'.repeat(MANY)}a`)).toBe(false)
    expect(isProtectedPath('/REVIEW.md//')).toBe(true)
  })
})
