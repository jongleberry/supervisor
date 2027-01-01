import { describe, expect, it } from 'vitest'
import { hitsFor } from './helpers/diff.js'

const change = (before: string, after: string, path = 'test/a.test.ts') =>
  hitsFor('tradeoff', { path, start: 3, lines: [`-  ${before}`, `+  ${after}`] })
const hit = (path = 'test/a.test.ts') => [`raises a timeout ${path}:3`]

const CI = '.github/workflows/ci.yml'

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
    expect(change(yaml(10), yaml(60), CI)).toEqual(hit(CI))
    expect(change(yaml(60), yaml(10), CI)).toEqual([])
    const py = (ms: number) => `run(name='a # b', timeout=${ms})`
    expect(change(py(10), py(60), 'tests/test_a.py')).toEqual(hit('tests/test_a.py'))
  })

  it('still strips a real trailing comment', () => {
    expect(change('timeout: 5000 // a', 'timeout: 5000 // 9000')).toEqual([])
    expect(change('timeout: 5000', 'timeout: 9000 // was 5000')).toEqual(hit())
  })

  it('keeps the whole line when an apostrophe could pair with a later quote', () => {
    const yaml = (ms: number) => `args: { name: it's, label: 'a # b', timeout: ${ms} }`
    expect(change(yaml(10), yaml(60), CI)).toEqual(hit(CI))
    expect(change(yaml(60), yaml(10), CI)).toEqual([])
  })

  it('keeps the whole line when a quote is still open at the marker', () => {
    expect(change("name: 'a // b, timeout: 100", "name: 'a // b, timeout: 200")).toEqual(hit())
  })
})

describe('numbers inside string arguments are not timeouts', () => {
  const call = (ms: string) => `withTimeout(fn, ${ms}, 'retry 1')`

  it('reads the number outside the string', () => {
    expect(change(call('60_000'), call('120_000'))).toEqual(hit())
    expect(change(call('120_000'), call('60_000'))).toEqual([])
  })

  it('does not read a number from a string that holds a paren and a comma (#262 case)', () => {
    const run = (ms: number) => `withTimeout(() => run("), ${ms}, ok"), ms)`
    // The only number is inside the string and `ms` is unchanged: nothing is raised, so no hit.
    expect(change(run(100), run(200))).toEqual([])
  })
})
