import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const trade = (...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), ['tradeoff']).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )

describe('tests moved across files', () => {
  const opener = "-  it('works', () => {"
  const added = "+  it('works', () => {"

  it('stays clean when a test is removed in one file and added in another', () => {
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [opener] },
        { path: 'test/b.test.ts', lines: [added] },
      ),
    ).toEqual([])
  })

  it('stays clean when a whole test file is deleted and its tests reappear', () => {
    const tests = (sign: string) =>
      ['works', 'also'].flatMap((title) => [`${sign}it('${title}', () => {`, `${sign}})`])
    expect(
      trade(
        { path: 'test/a.test.ts', status: 'deleted', lines: tests('-') },
        { path: 'test/b.test.ts', lines: tests('+') },
      ),
    ).toEqual([])
  })

  it('still fires for a removed test with no match anywhere', () => {
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [opener] },
        { path: 'test/b.test.ts', lines: ["+  it('other', () => {"] },
      ),
    ).toEqual(['removes a test test/a.test.ts:1'])
  })

  it('still fires when two removed tests share one added test', () => {
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [opener] },
        { path: 'test/c.test.ts', lines: [opener] },
        { path: 'test/b.test.ts', lines: [added] },
      ),
    ).toEqual(['removes a test test/c.test.ts:1'])
  })

  it('still fires for a deleted file when only some of its tests moved', () => {
    expect(
      trade(
        { path: 'test/a.test.ts', status: 'deleted', lines: [opener, "-  it('lost', () => {"] },
        { path: 'test/b.test.ts', lines: [added] },
      ),
    ).toEqual(['removes a test test/a.test.ts'])
  })

  it('still fires for a deleted file with no openers', () => {
    expect(trade({ path: 'test/a.test.ts', status: 'deleted', lines: ['-const x = 1'] })).toEqual([
      'removes a test test/a.test.ts',
    ])
  })

  it('matches a moved title whatever its quote style', () => {
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [opener] },
        { path: 'test/b.test.ts', lines: ['+  it("works", () => {'] },
      ),
    ).toEqual([])
  })

  it('matches a moved named function', () => {
    expect(
      trade(
        { path: 'tests/test_a.py', lines: ['-def test_works():'] },
        { path: 'tests/test_b.py', lines: ['+def test_works():'] },
      ),
    ).toEqual([])
  })

  it('reads the title after a table, not the rows', () => {
    const each = (title: string, rows = "[['a'], ['b']]") =>
      `  it.each(${rows})('${title}', () => {`
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [`-${each('one')}`] },
        { path: 'test/b.test.ts', lines: [`+${each('two')}`] },
      ),
    ).toEqual(['removes a test test/a.test.ts:1'])
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [`-${each('one')}`] },
        { path: 'test/b.test.ts', lines: [`+${each('one', "[['c']]")}`] },
      ),
    ).toEqual([])
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [`-${each('one', '[(1)]')}`] },
        { path: 'test/b.test.ts', lines: [`+${each('one', '[(2)]')}`] },
      ),
    ).toEqual([])
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [`-${each('one', "[')(']")}`] },
        { path: 'test/b.test.ts', lines: [`+${each('two', "[')(']")}`] },
      ),
    ).toEqual(['removes a test test/a.test.ts:1'])
  })

  it.each([
    '  it.each`a|b`(',
    '  it.each([1, 2',
    '  it.each(rows)',
    '  it.each(rows)(name, () => {',
    "  it.each(rows)(name, 'same assertion', () => {",
    "  it.each(['a\\'b', 'x'])(name, () => {",
  ])('never matches a table opener without a readable title: %s', (opener) => {
    expect(
      trade(
        { path: 'test/a.test.ts', lines: [`-${opener}`] },
        { path: 'test/b.test.ts', lines: [`+${opener}`] },
      ),
    ).toEqual(['removes a test test/a.test.ts:1'])
  })

  it('never matches bare attributes across files', () => {
    expect(
      trade(
        { path: 'src/a.spec.rs', lines: ['-#[test]'] },
        { path: 'src/b.spec.rs', lines: ['+#[test]'] },
      ),
    ).toEqual(['removes a test src/a.spec.rs:1'])
  })

  it('does not count a test added in a source file as a move', () => {
    expect(
      trade({ path: 'test/a.test.ts', lines: [opener] }, { path: 'src/b.ts', lines: [added] }),
    ).toEqual(['removes a test test/a.test.ts:1'])
  })
})

describe('titles a formatter wrapped onto their own line', () => {
  const path = 'test/a.test.ts'
  const wrapped = (sign: string, title: string, call = 'it.each(ALL_KINDS)') => [
    `${sign}  ${call}(`,
    `${sign}    '${title}',`,
    `${sign}    async (kind) => {`,
  ]

  it('pairs each test with its own title, not with another test of the block', () => {
    const lines = [
      "-  it.each(KINDS)('one', async (kind) => {",
      "-  it.each(KINDS)('two', async (kind) => {",
      ...wrapped('+', 'one'),
      ' ',
      ...wrapped('+', 'two'),
    ]
    expect(trade({ path, lines })).toEqual([])
    expect(trade({ path, lines: [...lines.slice(0, 2), ' ', ...lines.slice(2)] })).toEqual([])
  })

  it('pairs a title that is joined back onto the opening line', () => {
    const lines = [...wrapped('-', 'one', 'it'), ' ', "+  it('one', async () => {"]
    expect(trade({ path, lines })).toEqual([])
  })

  it('still fires when a wrapped test is replaced by another wrapped test', () => {
    const [gone, other] = [wrapped('-', 'one', 'it'), wrapped('+', 'two', 'it')]
    expect(trade({ path, lines: [...gone, ' ', ...other] })).toEqual([`removes a test ${path}:1`])
    expect(trade({ path, lines: gone }, { path: 'test/b.test.ts', lines: other })).toEqual([
      `removes a test ${path}:1`,
    ])
  })
})
