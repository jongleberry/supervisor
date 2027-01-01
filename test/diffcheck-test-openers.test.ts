import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const trade = (...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), ['tradeoff']).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )
/** Without the question about the whole of a file no grammar reads. */
const removals = (...files: Parameters<typeof diffOf>) =>
  trade(...files).filter((hit) => hit.startsWith('removes a test '))

describe('a table of cases is not a title (#457)', () => {
  const path = 'test/a.test.ts'

  it('still fires when a different test starts its table with the same row', () => {
    const lines = ["-  it.each(['a', 'b'])('one', fn)", ' ', "+  it.each(['a', 'b'])('two', fn)"]
    expect(trade({ path, lines })).toEqual([`removes a test ${path}:1`])
  })

  it('pairs a test whose table moved and changed its first row', () => {
    const lines = ["-  it.each(['a'])('one', fn)", ' ', "+  it.each(['c', 'a'])('one', fn)"]
    expect(trade({ path, lines })).toEqual([])
  })

  it('reads the title below a table that spans lines', () => {
    const table = (sign: string, title: string) => [
      `${sign}  it.each([`,
      `${sign}    ['a', 1],`,
      `${sign}  ])('${title}', (name, n) => {`,
      `${sign}    run(name, n)`,
      `${sign}  })`,
    ]
    expect(trade({ path, lines: [...table('-', 'one'), ' ', ...table('+', 'two')] })).toEqual([
      `removes a test ${path}:1`,
    ])
    expect(
      trade(
        { path, lines: table('-', 'one') },
        { path: 'test/b.test.ts', lines: table('+', 'one') },
      ),
    ).toEqual([])
  })
})

it('asks about a removed test in a hunk the parser cannot read', () => {
  const lines = [' const a = `', '   ${x', "-  it('one', () => {"]
  expect(trade({ path: 'test/a.test.ts', lines })).toEqual(['removes a test test/a.test.ts:3'])
})

it('does not read a test in a string as a test', () => {
  const lines = [' const source = `', "-  it('one', () => {})", ' `']
  expect(trade({ path: 'test/a.test.ts', lines })).toEqual([])
})

describe('a call that begins its line', () => {
  const path = 'test/a.test.ts'

  it('does not read a helper call inside a statement as a test', () => {
    expect(trade({ path, lines: ['-const ctx = context()'] })).toEqual([])
  })

  it('reads an awaited test, also below text that is not ASCII', () => {
    const lines = [" const name = 'é😀'", "-await test('one', fn)"]
    expect(trade({ path, lines })).toEqual([`removes a test ${path}:2`])
  })

  it('reports the first of two tests on a line when only the second is added back', () => {
    const lines = ["-it('lost', fn); it('kept', fn)", ' ', "+it('kept', fn)"]
    expect(trade({ path, lines })).toEqual([`removes a test ${path}:1`])
  })
})

describe('call-style tests in a language ast-grep does not read', () => {
  it.each([
    ['tests/Feature/ExampleTest.php', "it('has a page', function () {"],
    ['test/adds_test.dart', "  test('adds', () {"],
  ])('reports one removed from %s', (path, text) => {
    expect(trade({ path, lines: [`-${text}`] })).toEqual([`removes a test ${path}:1`])
  })

  it('pairs one that moved to another file', () => {
    const text = "it('has a page', function () {"
    expect(
      removals(
        { path: 'tests/ATest.php', lines: [`-${text}`] },
        { path: 'tests/BTest.php', lines: [`+${text}`] },
      ),
    ).toEqual([])
  })

  it('does not read a method of a test context as a test', () => {
    expect(trade({ path: 'tests/test_a.py', lines: ['-    context.set(1)'] })).toEqual([])
  })
})

describe('a title wrapped onto the line below', () => {
  const moved = (title: string) => ['-  test(', "-    'one',", ' ', '+  test(', `+    '${title}',`]

  it.each([
    ['in another language', 'test/a_test.dart', []],
    ['in a hunk the parser cannot read', 'test/a.test.ts', [' const a = `', '   ${x']],
  ])('tells two tests apart %s', (_, path, before) => {
    const at = before.length + 1
    expect(removals({ path, lines: [...before, ...moved('two')] })).toEqual([
      `removes a test ${path}:${at}`,
    ])
    expect(removals({ path, lines: [...before, ...moved('one')] })).toEqual([])
  })
})

it('reports a removed call whose title is below the hunk', () => {
  expect(trade({ path: 'test/a_test.dart', lines: ['-  test('] })).toEqual([
    'removes a test test/a_test.dart:1',
  ])
})

it('asks about a moved test whose title is a variable', () => {
  const text = 'it(testName, () => {'
  expect(
    trade(
      { path: 'test/a.test.ts', lines: [`-${text}`] },
      { path: 'test/b.test.ts', lines: [`+${text}`] },
    ),
  ).toEqual(['removes a test test/a.test.ts:1'])
})
