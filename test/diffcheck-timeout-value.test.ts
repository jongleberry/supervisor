import { describe, expect, it } from 'vitest'
import { timeoutRaised, timeoutValue } from '../src/diffcheck/timeout-value.js'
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

describe('timeoutValue', () => {
  it.each([
    ['timeout: 1000', 1000],
    ['timeout: 0', Infinity],
    ['  }, 2_000)', 2000],
    ["it('timeout 5', fn, 2000)", 2000],
    ['jest.setTimeout(3000)', 3000],
    ['timeout: foo,', null],
    ['no setting here', undefined],
  ])('%s', (text, expected) => {
    expect(timeoutValue(text)).toBe(expected)
  })

  it('treats a missing or unreadable old value as raised, and no new value as not', () => {
    expect(timeoutRaised('x', 'timeout: 5')).toBe(true)
    expect(timeoutRaised('timeout: 5', 'x')).toBe(false)
  })
})
