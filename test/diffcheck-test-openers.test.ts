import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const trade = (...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), ['tradeoff']).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )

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
