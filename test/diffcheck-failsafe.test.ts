import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf, hitsFor } from './helpers/diff.js'

const hits = (path: string, lines: string[]) => hitsFor('tradeoff', { path, start: 3, lines })
const T = 'test/a.test.ts'
const raised = (path: string) => [`raises a timeout ${path}:3`]

describe('a timeout is flagged unless it is proved the same or lower', () => {
  it.each([
    [
      'a renamed test with a raised timeout',
      "it('old name', fn, 2000)",
      "it('new name', fn, 20000)",
    ],
    ['a timeout added to a multiline test', '})', '}, 30000)'],
    ['a shorthand timeout', 'run({ timeout: 2000 })', 'run({ timeout })'],
    ['a constant on a closing line', '}, 2000)', '}, LONG_TIMEOUT)'],
    [
      'a constant on a one-line test',
      "it('x', () => { go() }, 2000)",
      "it('x', () => { go() }, LIMIT)",
    ],
    ['a new key', 'timeout: 10', 'hookTimeout: 5'],
    ['a flag with a variable', 'vitest --timeout 5000', 'vitest --timeout $LIMIT'],
  ])('%s', (_name, before, after) => {
    expect(hits(T, [`-  ${before}`, `+  ${after}`])).toEqual(raised(T))
  })

  it('labels a timeout that pairs with nothing as "was: none"', () => {
    const lines = ['-})', '+}, 30000)']
    const [hit] = scanDiff(diffOf({ path: T, lines }), ['tradeoff'])
    expect(hit?.text).toBe('+}, 30000) (was: none)')
  })

  it('reports a line once, however many of its timeouts are unproved', () => {
    expect(hits(T, ['+  { testTimeout: 5, hookTimeout: 6 }'])).toEqual(raised(T))
  })

  it('does not let one removed timeout prove two added ones', () => {
    const lines = ['-  timeout: 100,', '+  timeout: 100,', '+  timeout: 100,']
    expect(hits(T, lines)).toEqual(['raises a timeout test/a.test.ts:4'])
  })

  it('proves each added timeout against its own removed one, in any order', () => {
    const lines = ['-  timeout: 100,', '-  timeout: 5000,', '+  timeout: 4000,', '+  timeout: 90,']
    expect(hits(T, lines)).toEqual([])
  })

  it('does not prove a higher one with a smaller removed value', () => {
    const lines = ['-  timeout: 10,', '-  timeout: 50,', '+  timeout: 60,', '+  timeout: 5,']
    expect(hits(T, lines)).toEqual(raised(T))
  })

  it.each([
    ['a lowered timeout on an unchanged title', "it('a', fn, 20000)", "it('a', fn, 2000)"],
    ['a lowered closing timeout', '}, 2000)', '}, 1000)'],
  ])('keeps %s clean', (_name, before, after) => {
    expect(hits(T, [`-  ${before}`, `+  ${after}`])).toEqual([])
  })
})

describe('a test title is not a timeout', () => {
  it.each([
    "it('timeout returns HTTP 504', fn)",
    'it("timeout after 30 seconds", async () => {',
    "test.each(rows)('timeout of %d', fn)",
    "it('retries: 3 then fails', fn)",
  ])('ignores %s on a new line', (line) => {
    expect(hits(T, [`+  ${line}`])).toEqual([])
  })

  it('still reads a timeout option after the title', () => {
    expect(hits(T, ["+  it('timeout 504', { timeout: 30000 }, fn)"])).toEqual(raised(T))
  })

  it('ignores an error class and a comment', () => {
    expect(hits(T, ['+  throw new TimeoutError(x)', '+  // timeout: 30 seconds'])).toEqual([])
  })
})

describe('a retry is reported only when added or raised', () => {
  const retry = (before: string | undefined, after: string, path = 'vitest.config.ts') =>
    hits(path, [...(before ? [`-  ${before}`] : []), `+  ${after}`])
  const added = (path: string) => [`adds a retry ${path}:3`]

  it.each([
    ['a lowered count', 'retry: 3,', 'retry: 1,', 'vitest.config.ts'],
    ['an unchanged count', 'retries: 2', 'retries: 2 // same', 'vitest.config.ts'],
    ['a count set to zero', 'retries: 2', 'retries: 0', 'vitest.config.ts'],
    ['a flag set to zero', '"test": "pw --retries=3"', '"test": "pw --retries=0"', 'package.json'],
    ['a flag lowered', '"test": "pw --reruns 3"', '"test": "pw --reruns 1"', 'package.json'],
    ['a disabled retry', 'retry: 2', 'retry: false', 'vitest.config.ts'],
  ])('keeps %s clean', (_name, before, after, path) => {
    expect(retry(before, after, path)).toEqual([])
  })

  it.each([
    ['a raised count', 'retry: 1,', 'retry: 3,'],
    ['a retry turned on', 'retry: 0,', 'retry: 2,'],
    ['a retry that is not a number', 'retry: 1,', 'retry: attempts,'],
    ['a retry call that is not a number', 'retry(1)', 'retry(() => go())'],
    ['a count on a renamed key', 'retries: 3,', 'maxRetries: 4,'],
  ])('flags %s', (_name, before, after) => {
    expect(retry(before, after)).toEqual(added('vitest.config.ts'))
  })

  it('flags a flag without a count and a retry action', () => {
    expect(retry(undefined, '"test": "pytest --retry"', 'package.json')).toEqual(
      added('package.json'),
    )
    expect(retry(undefined, '- uses: nick-fields/retry@abc', '.github/workflows/ci.yml')).toEqual(
      added('.github/workflows/ci.yml'),
    )
  })

  it('ignores a retry in a comment', () => {
    expect(retry(undefined, '// retries: 3')).toEqual([])
  })
})

describe('a retry count in each place it is set', () => {
  it.each([
    ['test/a.test.ts', 'this.retries(3)', 1],
    ['test/a.test.ts', 'this.retries(0)', 0],
    ['test/a.test.ts', 'jest.retryTimes(2)', 1],
    ['.github/workflows/ci.yml', 'retries: 3', 1],
    ['.github/workflows/ci.yml', 'retries: false', 0],
    ['.github/workflows/ci.yml', '# retries: 3', 1],
  ])('%s: %s', (path, line, count) => {
    expect(hitsFor('tradeoff', { path, lines: [`+  ${line}`] })).toHaveLength(count)
  })
})
