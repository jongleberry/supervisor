import { describe, expect, it } from 'vitest'
import { bareTimeout, namedTimeouts, numberOf, positional } from '../src/diffcheck/timeout-value.js'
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

  it('makes each flag its own entry keyed by its name', () => {
    const entries = namedTimeouts('vitest --testTimeout 5000 --hookTimeout=1000 --run')
    expect(entries).toEqual([
      { key: '--testtimeout vitest --testTimeout # --hookTimeout=# --run', value: 5000 },
      { key: '--hooktimeout vitest --testTimeout # --hookTimeout=# --run', value: 1000 },
    ])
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

  it('reads a bare number only', () => {
    expect(bareTimeout('  30000,')).toBe(30000)
    expect(bareTimeout('  10 * 1000,')).toBe(10000)
    expect(bareTimeout('  0,')).toBe(Infinity)
    expect(bareTimeout('  fn,')).toBeUndefined()
    expect(bareTimeout('  30000')).toBeUndefined()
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

  it.each([
    ['  }, 2_000)', { value: 2000, closing: true }],
    ['  }, 0)', { value: Infinity, closing: true }],
    ['  }, LONG_TIMEOUT)', { value: null, closing: true }],
    ["it('x', fn, 2000)", { value: 2000, closing: false }],
    ["it('x', async () => { run() }, LIMIT)", { value: null, closing: false }],
    ["it('x', runTest, 2000)", { value: 2000, closing: false }],
    ["it('x', runTest, LONG_TIMEOUT)", { value: null, closing: false }],
    ["it('x', runTest, cfg.ms * 2)", { value: null, closing: false }],
    ['beforeEach(setup, LIMIT)', { value: null, closing: false }],
    ["it('x', runTest)", undefined],
    ["it('x', fn, { timeout: 5 })", undefined],
    ["it('x', { timeout: 5 }, fn)", undefined],
    ["it('x', { timeout: 5 }, async () => {}, LIMIT)", { value: null, closing: false }],
    ["it('x', () => run(1, 2))", undefined],
    ['add(1, 20)', undefined],
  ])('positional %s', (text, expected) => {
    expect(positional(text)).toMatchObject(expected ?? {})
    expect(positional(text) === undefined).toBe(expected === undefined)
  })

  it.each([
    ['timeout: 1000', [{ key: 'timeout: #', value: 1000 }]],
    [
      '{ testTimeout: 5, hookTimeout }',
      [
        { key: '{ testTimeout: #, hookTimeout }', value: 5 },
        { key: 'hooktimeout#shorthand', value: null },
      ],
    ],
    ['jest.setTimeout(3000)', [{ key: 'jest.setTimeout(#)', value: 3000 }]],
    [
      'vitest --timeout 5000 --coverage',
      [{ key: '--timeout vitest --timeout # --coverage', value: 5000 }],
    ],
    ['run --timeout $LIMIT', [{ key: '--timeout run --timeout #', value: null }]],
    ['new TimeoutError(x), { TimeoutError }', []],
    ['no setting here', []],
  ])('namedTimeouts %s', (text, expected) => {
    expect(namedTimeouts(text).map(({ at: _at, ...rest }) => rest)).toEqual(expected)
  })
})
