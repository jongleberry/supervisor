import { describe, expect, it } from 'vitest'
import { stripComment } from '../src/diffcheck/strip-comment.js'
import { namedTimeouts } from '../src/diffcheck/timeout-value.js'
import { hitsFor } from './helpers/diff.js'

const change = (before: string, after: string, path = 'test/a.test.ts') =>
  hitsFor('tradeoff', { path, start: 3, lines: [`-  ${before}`, `+  ${after}`] })
const hit = (path = 'test/a.test.ts') => [`raises a timeout ${path}:3`]

describe('a comment marker inside a string is not a comment', () => {
  const config = (ms: number) => `export default { name: 'a // b', testTimeout: ${ms} }`

  it('reads a timeout written after a string holding //', () => {
    expect(change(config(1000), config(600000), 'vitest.config.ts')).toEqual(
      hit('vitest.config.ts'),
    )
    expect(change(config(600000), config(1000), 'vitest.config.ts')).toEqual([])
  })

  it('reads a timeout written after a string holding # in a YAML or py-style line', () => {
    const yaml = (ms: number) => `args: { name: "a # b", timeout: ${ms} }`
    expect(change(yaml(10), yaml(60))).toEqual(hit())
    expect(change(yaml(60), yaml(10))).toEqual([])
    const py = (ms: number) => `run(name='a # b', timeout=${ms})`
    expect(change(py(10), py(60))).toEqual(hit())
  })

  it('still strips a real trailing comment', () => {
    expect(stripComment('timeout: 5 // slow 99')).toBe('timeout: 5')
    expect(stripComment('timeout: 5 # slow 99')).toBe('timeout: 5')
    expect(stripComment("name: 'a // b' // note")).toBe("name: 'a // b'")
    expect(stripComment('a "x \\" // y" // z')).toBe('a "x \\" // y"')
    expect(stripComment('url: http://x, testTimeout: 5')).toBe('url: http://x, testTimeout: 5')
    expect(stripComment('// whole line')).toBe('// whole line')
    expect(change('timeout: 5000 // a', 'timeout: 5000 // 9000')).toEqual([])
    expect(change('timeout: 5000', 'timeout: 9000 // was 5000')).toEqual(hit())
  })

  it('keeps the whole line when an apostrophe could pair with a later quote', () => {
    const yaml = (ms: number) => `args: { name: it's, label: 'a # b', timeout: ${ms} }`
    expect(change(yaml(10), yaml(60))).toEqual(hit())
    expect(change(yaml(60), yaml(10))).toEqual([])
    expect(stripComment("it's fine # comment")).toBe("it's fine # comment")
  })

  it('keeps the whole line when a quote is still open at the marker', () => {
    expect(stripComment("it's // a, testTimeout: 5")).toBe("it's // a, testTimeout: 5")
    expect(change("name: 'a // b, timeout: 100", "name: 'a // b, timeout: 200")).toEqual(hit())
  })
})

describe('numbers inside string arguments are not timeouts', () => {
  const call = (ms: string) => `withTimeout(fn, ${ms}, 'retry 1')`

  it('reads the number outside the string', () => {
    expect(namedTimeouts(call('60_000'))).toEqual([
      { key: "withTimeout(fn,#, 'retry 1')", value: 60000 },
    ])
    expect(change(call('60_000'), call('120_000'))).toEqual(hit())
    expect(change(call('120_000'), call('60_000'))).toEqual([])
  })

  it('splits arguments outside quotes, with escapes and unclosed strings', () => {
    expect(namedTimeouts(`withTimeout(fn, 5, "a, 9 \\" 8", 'x')`)).toEqual([
      { key: expect.any(String), value: 5 },
    ])
    expect(namedTimeouts(`withTimeout(fn, 5, 'retry 1`)).toEqual([
      { key: expect.any(String), value: 5 },
    ])
    expect(namedTimeouts(`withTimeout('1', 'a 2')`)).toEqual([
      { key: expect.any(String), value: 1 },
    ])
  })

  it('does not read a number from a string that holds a paren and a comma (#262 case)', () => {
    const run = (ms: number) => `withTimeout(() => run("), ${ms}, ok"), ms)`
    // The only number is inside the string and `ms` is unchanged: nothing is raised, so no hit.
    expect(namedTimeouts(run(100))).toEqual([])
    expect(change(run(100), run(200))).toEqual([])
  })
})
