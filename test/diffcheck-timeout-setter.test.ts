import { describe, expect, it } from 'vitest'
import { namedTimeouts } from '../src/diffcheck/timeout-value.js'
import { hitsFor } from './helpers/diff.js'

const change = (before: string, after: string, path = 'test/a.test.ts') =>
  hitsFor('tradeoff', { path, start: 3, lines: [`-  ${before}`, `+  ${after}`] })
const hit = (path = 'test/a.test.ts') => [`raises a timeout ${path}:3`]

describe('a call sets a timeout only through a timeout setter', () => {
  const spec = (before: string | undefined, after: string) =>
    hitsFor('tradeoff', {
      path: 'e2e/a.spec.ts',
      start: 3,
      lines: [...(before === undefined ? [] : [`-  ${before}`]), `+  ${after}`],
    })
  const specHit = hit('e2e/a.spec.ts')

  it('does not hit a guard call that merely has "timeout" in its name, or its import', () => {
    expect(spec(undefined, 'protectPlaywrightHookTimeouts(test.info())')).toEqual([])
    expect(spec(undefined, 'withTimeout(fn, 60_000)')).toEqual([])
    expect(spec(undefined, "import { protectPlaywrightHookTimeouts } from './guards'")).toEqual([])
    expect(spec(undefined, "import { a, hookTimeout } from './guards'")).toEqual([])
    expect(spec(undefined, 'import {')).toEqual([])
    expect(spec(undefined, "import * as timeout from './t'")).toEqual([])
    expect(spec(undefined, "export { hookTimeout } from './guards'")).toEqual([])
    expect(spec(undefined, "const { hookTimeout } = require('./guards')")).toEqual([])
  })

  it('still hits a raised Playwright setTimeout, including an unreadable value', () => {
    expect(spec('test.setTimeout(30_000)', 'test.setTimeout(60_000)')).toEqual(specHit)
    expect(spec('test.setTimeout(60_000)', 'test.setTimeout(30_000)')).toEqual([])
    expect(spec('test.setTimeout(30_000)', 'test.setTimeout(ms * 2)')).toEqual(specHit)
    expect(spec('testInfo.setTimeout(30_000)', 'testInfo.setTimeout(60_000)')).toEqual(specHit)
  })

  it('still hits a raised set...Timeout or mocha timeout call', () => {
    const nav = 'page.setDefaultNavigationTimeout'
    expect(spec(`${nav}(5000)`, `${nav}(60000)`)).toEqual(specHit)
    expect(spec('page.setDefaultTimeout(5000)', 'page.setDefaultTimeout(60000)')).toEqual(specHit)
    expect(change('this.timeout(5000)', 'this.timeout(10000)')).toEqual(hit())
    expect(change('this.timeout(10000)', 'this.timeout(5000)')).toEqual([])
  })

  it('reads the setter name only for a call', () => {
    expect(namedTimeouts('protectTimeouts(x)')).toEqual([])
    expect(namedTimeouts('this.timeout(5000)')).toEqual([{ key: 'this.timeout(#)', value: 5000 }])
    expect(namedTimeouts('hookTimeout = 5000')).toEqual([{ key: 'hookTimeout = #', value: 5000 }])
  })
})
