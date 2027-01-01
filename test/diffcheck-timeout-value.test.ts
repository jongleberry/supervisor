import { describe, expect, it } from 'vitest'
import { numberOf } from '../src/diffcheck/text-settings.js'
import { hitsFor } from './helpers/diff.js'

const change = (before: string, after: string, path = 'test/a.test.ts') =>
  hitsFor('tradeoff', { path, start: 3, lines: [`-  ${before}`, `+  ${after}`] })
const hit = (path = 'test/a.test.ts') => [`raises a timeout ${path}:3`]

describe('a paired timeout compares the timeout itself', () => {
  it('catches a raise on a renamed test whose title holds a number', () => {
    const before = "it('case 1', { timeout: 1000 }, fn)"
    expect(change(before, "it('case 1 renamed', { timeout: 2000 }, fn)")).toEqual(hit())
    expect(change(before, "it('case 2', { timeout: 1000 }, fn)")).toEqual(hit())
    expect(change(before, "it('case 1', { timeout: 1000 }, fn)")).toEqual([])
  })

  it('does not hit a lowered timeout on an unchanged title, but hits a renamed test', () => {
    const before = "it('case 1', { timeout: 2000 }, fn)"
    expect(change(before, "it('case 1', { timeout: 1000 }, fn)")).toEqual([])
    expect(change(before, "it('case 2', { timeout: 1000 }, fn)")).toEqual(hit())
    expect(change("it('case 1', fn, 2000)", "it('case 1', fn, 1000)")).toEqual([])
    expect(change("it('case 1', fn, 2000)", "it('case 1 b', fn, 1000)")).toEqual(hit())
  })

  it.each([
    ['timeout: 5000', 'timeout: 10 * 1000', true],
    ['timeout: 10 * 1000', 'timeout: 5000', false],
    ['timeout: 10 * 1000', 'timeout: 20 * 1_000', true],
    ['timeout: 5000', 'timeout: SLOW_MS', true],
    ['timeout: 5000', 'timeout: cfg.timeout', true],
    ['timeout: 5000', 'timeout: 0', true],
    ['timeout: 0', 'timeout: 5000', false],
    ['timeout: 0', 'timeout: 0, // a', false],
    ['timeout: SLOW_MS', 'timeout: 5000', true],
    ['timeout: 5000', "timeout: '9000'", true],
    ['timeout: 5000', 'timeout: 9000 // slow', true],
    ['timeout: 5000', 'timeout:', true],
    ['timeout: 5000', 'timeout = 5000 + 1', true],
    ['timeout: 5000', 'timeout: 5000 * 2', true],
    ['timeout: 5.5', 'timeout: 6.5', true],
  ])('%s -> %s', (before, after, flagged) => {
    expect(change(before, after, 'vitest.config.ts')).toEqual(
      flagged ? hit('vitest.config.ts') : [],
    )
  })

  it('reads a positional product and ignores prose that mentions a timeout', () => {
    expect(change('}, 2000)', '}, 10 * 1000)')).toEqual(hit())
    expect(change('}, 10 * 1000)', '}, 2000)')).toEqual([])
    expect(change('// the timeout is slow', '// the timeout is fast')).toEqual([])
  })

  it('reads a CLI flag', () => {
    const pkg = (a: string, b: string) => change(`"test": "${a}"`, `"test": "${b}"`, 'package.json')
    expect(pkg('vitest --timeout 5000', 'vitest --timeout 9000')).toEqual(hit('package.json'))
    expect(pkg('vitest --timeout=9000', 'vitest --timeout=5000')).toEqual([])
  })
})

describe('several timeout flags on one line', () => {
  const pkg = (a: string, b: string) => change(`"test": "${a}"`, `"test": "${b}"`, 'package.json')

  it('reads a second timeout flag after the first', () => {
    const before = 'vitest --testTimeout 5000 --hookTimeout 1000'
    expect(pkg(before, 'vitest --testTimeout 5000 --hookTimeout 60000')).toEqual(
      hit('package.json'),
    )
    expect(pkg(before, 'vitest --testTimeout 60000 --hookTimeout 1000')).toEqual(
      hit('package.json'),
    )
    expect(pkg(before, 'vitest --testTimeout 1000 --hookTimeout 1000')).toEqual([])
    expect(pkg(before, 'vitest --testTimeout 1000 --hookTimeout 5000')).toEqual(hit('package.json'))
  })
})

describe('a positional timeout with a trailing comma or on a line of its own', () => {
  it('reads a trailing comma before the closing parenthesis', () => {
    expect(change("it('case', fn, 1000,)", "it('case', fn, 30000,)")).toEqual(hit())
    expect(change("it('case', fn, 30000,)", "it('case', fn, 1000,)")).toEqual([])
    expect(change("it('case', fn, 1000)", "it('case', fn, 30000,)")).toEqual(hit())
    expect(change("it('case', fn, 1000,)", "it('case', fn, 1000)")).toEqual([])
  })

  const form = (value: string, next = ')', head = 'it(') =>
    hitsFor('tradeoff', {
      path: 'test/a.test.ts',
      start: 1,
      lines: [` ${head}`, "   'title',", '   fn,', '-  30000,', `+  ${value},`, ` ${next}`],
    })

  it('reads the timeout of a Prettier multi-line test call', () => {
    expect(form('60000')).toEqual(['raises a timeout test/a.test.ts:4'])
    expect(form('1000')).toEqual([])
    expect(form('60000', ');', 'test.skip(')).toEqual(['raises a timeout test/a.test.ts:4'])
  })

  it('does not read a numeric line outside a test call or that does not end the arguments', () => {
    expect(form('60000', ')', 'add(')).toEqual([])
    expect(form('60000', '2000,')).toEqual([])
  })

  it('reads a numeric last line of a hunk that ends in the call', () => {
    const lines = ['-  30000,', '+  60000,']
    expect(hitsFor('tradeoff', { path: 'test/a.test.ts', lines })).toEqual([
      'raises a timeout test/a.test.ts:1',
    ])
  })
})

describe('a test title stays in the pairing key', () => {
  const swap = (removed: string[], added: string[]) =>
    hitsFor('tradeoff', {
      path: 'test/a.test.ts',
      start: 3,
      lines: [...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`)],
    })

  it('reports the raise of one test when another test with the same shape was lowered', () => {
    expect(
      swap(
        ["it('fast', fn, 1000)", "it('slow', fn, 9000)"],
        ["it('fast', fn, 5000)", "it('slow', fn, 1000)"],
      ),
    ).toEqual(hit())
  })

  it('still pairs an unchanged title when only the value is lowered', () => {
    expect(swap(["it('fast', fn, 9000)"], ["it('fast', fn, 1000)"])).toEqual([])
  })
})

describe('timeout readers', () => {
  it.each([
    ['10 * 1_000', 10000],
    ['0', 0],
    ["'9000'", 9000],
    ['cfg.ms', null],
    ['', null],
  ])('numberOf %s', (expr, expected) => {
    expect(numberOf(expr)).toBe(expected)
  })

  const added = (line: string) => change('', line)

  it.each([
    ["it('x', fn, 2000)"],
    ["it('x', async () => { run() }, LIMIT)"],
    ["it('x', runTest, cfg.ms * 2)"],
    ['beforeEach(setup, LIMIT)'],
    ["it('x', { timeout: 5 }, async () => {}, LIMIT)"],
    ['jest.setTimeout(3000)'],
    ['const o = { testTimeout: 5, hookTimeout }'],
    ["execSync('vitest --timeout 5000 --coverage')"],
  ])('reads a timeout in %s', (line) => {
    expect(added(line)).toEqual(hit())
  })

  it.each([
    ["it('x', runTest)"],
    ["it('x', () => run(1, 2))"],
    ['beforeEach(setup)'],
    ['add(1, 20)'],
    ['throw new TimeoutError(x)'],
    ['this.timeout()'],
    ['const o = { onTimeout: () => stop() }'],
    ['interface Options { timeout: number }'],
  ])('reads none in %s', (line) => {
    expect(added(line)).toEqual([])
  })

  it.each([
    ['(5000)', '(6000)', true],
    ['6000 / 2', '9000 / 2', true],
    ['6000 - 1', '5000 - 1', false],
    ['5000 % 7', '5000 % 9', true],
    ['5000', "'soon'", true],
    ['5000', 'base + 1', true],
  ])('compares %s with %s', (before, after, flagged) => {
    const line = (value: string) => `const timeout = ${value}`
    expect(change(line(before), line(after))).toEqual(flagged ? hit() : [])
  })
})
