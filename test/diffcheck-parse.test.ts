import { describe, expect, it } from 'vitest'
import { formatHit, hitBlockers, scanDiff } from '../src/diffcheck/index.js'
import { parseDiff } from '../src/diffcheck/parse.js'
import { unquotePath } from '../src/diffcheck/path.js'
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

describe('parseDiff on a diff it cannot read whole', () => {
  const FILE = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n'

  it.each([
    ['a truncated hunk', `${FILE}@@ -1,3 +1,3 @@\n ctx\n-old\n`, 'truncated'],
    ['a hunk cut before the next file', `${FILE}@@ -1,2 +1,2 @@\n-a\n` + FILE, 'truncated'],
    ['a hunk with extra added lines', `${FILE}@@ -1,1 +1,1 @@\n-a\n+b\n+c\n`, 'more lines'],
    ['a hunk with extra removed lines', `${FILE}@@ -1 +1 @@\n-a\n-b\n+c\n`, 'more lines'],
    ['text with no file header', '{"message":"oops"}\n', "no 'diff --git' header"],
  ])('throws for %s', (_name, diff, message) => {
    expect(() => parseDiff(diff)).toThrow(message)
  })

  it('reads an omitted count as 1', () => {
    const files = parseDiff(`${FILE}@@ -4 +4 @@\n-a\n+b\n`)
    expect(files[0]!.lines.map((line) => line.text)).toEqual(['a', 'b'])
  })

  it('does not count a no-newline marker as a line', () => {
    const diff = `${FILE}@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n`
    expect(parseDiff(diff)[0]!.lines).toHaveLength(2)
  })

  it('reads a well-formed diff with several hunks and a zero-count side', () => {
    const diff = `${FILE}@@ -0,0 +1,2 @@\n+a\n+b\n@@ -9,2 +10,0 @@\n-c\n-d\n`
    expect(parseDiff(diff)[0]!.lines.map((line) => line.text)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('reads blank input as no files', () => {
    expect(parseDiff('\n')).toEqual([])
  })
})

describe('formatting', () => {
  it('prints a hit with its place and changed line', () => {
    const [hit] = scanDiff(diffOf({ path: 'a.sh', lines: ['+rm -rf x'] }))
    expect(formatHit(hit!)).toBe('always-human: irreversible delete: a.sh:1: +rm -rf x')
  })

  it('prints a path hit without a line and labels a question', () => {
    const hits = scanDiff(diffOf({ path: 'test/a.test.ts', lines: ['+it.skip(1)'] }))
    expect(formatHit(hits[0]!)).toBe('test trade-off: may retry tests: test/a.test.ts')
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
    const checksOf = (hits: ReturnType<typeof scanDiff>) => [
      ...new Set(hits.map((hit) => hit.check)),
    ]
    expect(checksOf(scanDiff(diff, ['tradeoff']))).toEqual(['tradeoff'])
    expect(checksOf(scanDiff(diff, ['always-human']))).toEqual(['always-human'])
    expect(checksOf(scanDiff(diff))).toEqual(['always-human', 'tradeoff'])
  })
})

describe('quoted paths', () => {
  const rename = (from: string, to: string) =>
    [`diff --git "a/${from}" "b/${to}"`, `rename from "${from}"`, `rename to "${to}"`].join('\n')

  it('decodes octal escapes as UTF-8 in rename lines and the header', () => {
    const [file] = parseDiff(rename('migrations/\\303\\251.sql', 'src/\\303\\251.sql') + '\n')
    expect([file!.oldPath, file!.path, file!.status]).toEqual([
      'migrations/é.sql',
      'src/é.sql',
      'renamed',
    ])
  })

  it('flags a move out of migrations whose name is quoted', () => {
    const diff = rename('migrations/\\303\\251.sql', 'src/a.sql') + '\n'
    const hits = scanDiff(diff, ['always-human'])
    expect(hits.map((hit) => [hit.rule, hit.file])).toEqual([['migration', 'src/a.sql']])
  })

  it('reads quoted --- and +++ paths, and ignores /dev/null', () => {
    const diff = [
      'diff --git a/x b/x',
      '--- "a/dir/\\303\\251 \\"q\\".txt"\t',
      '+++ "b/dir/\\303\\251 \\"q\\".txt"',
      '@@ -1 +1 @@',
      '-a',
      '+b',
      'diff --git a/n b/n',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/n',
      '@@ -0,0 +1 @@',
      '+z',
      'diff --git a/gone b/gone',
      '--- a/gone',
      '+++ /dev/null',
    ].join('\n')
    expect(parseDiff(diff).map((file) => [file.oldPath, file.path])).toEqual([
      ['dir/é "q".txt', 'dir/é "q".txt'],
      ['n', 'n'],
      ['gone', 'gone'],
    ])
  })

  it('unquotes escapes and leaves an unquoted path alone', () => {
    expect(unquotePath('plain/a b.ts')).toBe('plain/a b.ts')
    expect(unquotePath('"')).toBe('"')
    expect(unquotePath('"a\\"')).toBe('a')
    expect(unquotePath('"a\\tb\\nc\\\\d\\qe"')).toBe('a\tb\nc\\dqe')
    expect(unquotePath('"\\a\\b\\f\\r\\v"')).toBe('\x07\b\f\r\v')
    expect(unquotePath('"café\\1"')).toBe('café\x01')
  })
})
