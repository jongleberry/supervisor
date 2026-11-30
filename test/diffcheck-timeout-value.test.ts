import { describe, expect, it } from 'vitest'
import { namedTimeouts, numberOf, positional } from '../src/diffcheck/timeout-value.js'
import { hitsFor } from './helpers/diff.js'

const change = (before: string, after: string, path = 'test/a.test.ts') =>
  hitsFor('tradeoff', { path, start: 3, lines: [`-  ${before}`, `+  ${after}`] })
const hit = (path = 'test/a.test.ts') => [`raises a timeout ${path}:3`]

describe('a paired timeout compares the timeout itself', () => {
  it('catches a raise on a renamed test whose title holds a number', () => {
    const before = "it('case 1', { timeout: 1000 }, fn)"
    expect(change(before, "it('case 1 renamed', { timeout: 2000 }, fn)")).toEqual(hit())
    expect(change(before, "it('case 2', { timeout: 1000 }, fn)")).toEqual([])
  })

  it('does not hit a lowered timeout on a renamed test', () => {
    const before = "it('case 1', { timeout: 2000 }, fn)"
    expect(change(before, "it('case 2', { timeout: 1000 }, fn)")).toEqual([])
    expect(change("it('case 1', fn, 2000)", "it('case 1 b', fn, 1000)")).toEqual([])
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
    ['vitest --timeout 5000 --coverage', [{ key: 'vitest --timeout #', value: 5000 }]],
    ['run --timeout $LIMIT', [{ key: 'run --timeout #', value: null }]],
    ['new TimeoutError(x), { TimeoutError }', []],
    ['no setting here', []],
  ])('namedTimeouts %s', (text, expected) => {
    expect(namedTimeouts(text)).toEqual(expected)
  })
})
