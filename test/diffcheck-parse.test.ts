import { describe, expect, it } from 'vitest'
import { formatHit, hitBlockers, scanDiff } from '../src/diffcheck/index.js'
import { parseDiff } from '../src/diffcheck/parse.js'
import { diffOf } from './helpers/diff.js'

describe('parseDiff', () => {
  it('reads files, statuses, renames and line numbers', () => {
    const diff = [
      diffOf(
        { path: 'a.ts', lines: [' keep', '-old', '+new', '+more', ' tail'], start: 7 },
        { path: 'b.ts', lines: ['+x'], status: 'added' },
        { path: 'c.ts', lines: ['-y'], status: 'deleted' },
        { path: 'd.ts', status: 'renamed', from: 'e.ts' },
      ),
      'Binary files a/x.png and b/x.png differ',
    ].join('')
    const files = parseDiff(diff)
    expect(files.map((file) => [file.path, file.oldPath, file.status])).toEqual([
      ['a.ts', 'a.ts', 'modified'],
      ['b.ts', 'b.ts', 'added'],
      ['c.ts', 'c.ts', 'deleted'],
      ['d.ts', 'e.ts', 'renamed'],
    ])
    expect(files[0]!.lines.map((line) => [line.kind, line.line, line.text])).toEqual([
      ['remove', 8, 'old'],
      ['add', 8, 'new'],
      ['add', 9, 'more'],
    ])
  })

  it('skips text before the first file and a no-newline marker', () => {
    const files = parseDiff(
      'From abc\n\n' + diffOf({ path: 'a.ts', lines: ['+x', '\\ No newline at end of file'] }),
    )
    expect(files).toHaveLength(1)
    expect(files[0]!.lines).toHaveLength(1)
  })

  it('does not read a content line that looks like a header', () => {
    const files = parseDiff(diffOf({ path: 'a.ts', lines: ['-- a', '++ b', '+++ c'] }))
    expect(files[0]!.lines.map((line) => line.text)).toEqual(['- a', '+ b', '++ c'])
  })
})

describe('formatting', () => {
  it('prints a hit with its place and changed line', () => {
    const [hit] = scanDiff(diffOf({ path: 'a.sh', lines: ['+rm -rf x'] }))
    expect(formatHit(hit!)).toBe('always-human: irreversible delete: a.sh:1: +rm -rf x')
  })

  it('prints a path hit without a line and labels the trade-off check', () => {
    const hits = scanDiff(diffOf({ path: 'test/a.test.ts', lines: ['+it.skip(1)'] }))
    expect(formatHit(hits[0]!)).toBe(
      'flake-fix trade-off: adds a skip: test/a.test.ts:1: +it.skip(1)',
    )
    const [path] = scanDiff(diffOf({ path: '.env', lines: ['+A=1'] }), ['always-human'])
    expect(formatHit(path!)).toBe('always-human: secrets file: .env')
  })

  it('caps the blockers and counts the rest', () => {
    const lines = Array.from({ length: 12 }, () => '+rm -rf x')
    const blockers = hitBlockers(scanDiff(diffOf({ path: 'a.sh', lines })))
    expect(blockers).toHaveLength(11)
    expect(blockers.at(-1)).toBe('and 2 more diff hits')
    expect(hitBlockers([])).toEqual([])
  })

  it('runs only the checks it is given', () => {
    const diff = diffOf({ path: 'test/a.test.ts', lines: ['+it.skip(1)', '+rm -rf x'] })
    expect(scanDiff(diff, ['tradeoff']).map((hit) => hit.check)).toEqual(['tradeoff'])
    expect(scanDiff(diff, ['always-human']).map((hit) => hit.check)).toEqual(['always-human'])
    expect(scanDiff(diff)).toHaveLength(2)
  })
})
