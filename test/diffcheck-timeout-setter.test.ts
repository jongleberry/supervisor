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
    expect(spec(undefined, 'guardTimeouts(test.info(), fn)')).toEqual([])
    expect(spec(undefined, "import { protectPlaywrightHookTimeouts } from './guards'")).toEqual([])
    expect(spec(undefined, "import { a, hookTimeout } from './guards'")).toEqual([])
    expect(spec(undefined, 'import {')).toEqual([])
    expect(spec(undefined, "import * as timeout from './t'")).toEqual([])
    expect(spec(undefined, "export { hookTimeout } from './guards'")).toEqual([])
    expect(spec(undefined, "const { hookTimeout } = require('./guards')")).toEqual([])
    expect(spec(undefined, "const { a } = require('./timeout-helper')")).toEqual([])
  })

  it('reads the code after an import statement on the same line', () => {
    const line = (ms: string) => `import { helper } from './helper'; const timeout = ${ms}`
    expect(spec(line('5_000'), line('60_000'))).toEqual(specHit)
    expect(spec(line('60_000'), line('5_000'))).toEqual([])
    expect(spec(undefined, "import { a } from './timeout'")).toEqual([])
    expect(spec(undefined, "export * from './timeout'")).toEqual([])
  })

  it('does not count a parenthesis inside a string', () => {
    for (const call of [
      (ms: string) => `withTimeout(() => run(")"), ${ms})`,
      (ms: string) => `withTimeout(() => page.getByText(')'), ${ms})`,
      (ms: string) => `withTimeout(() => run('it\\'s )'), ${ms})`,
    ]) {
      expect(spec(call('5_000'), call('60_000'))).toEqual(specHit)
      expect(spec(call('60_000'), call('5_000'))).toEqual([])
    }
  })

  it('reads a destructured require with a default', () => {
    const line = (ms: string) => `const { timeout = ${ms} } = require('./config')`
    expect(spec(line('5_000'), line('60_000'))).toEqual(specHit)
    expect(spec(line('60_000'), line('5_000'))).toEqual([])
    expect(spec(undefined, "const { a, b } = require('./x')")).toEqual([])
  })

  it('fails safe when a regex literal may hide a parenthesis', () => {
    const call = (ms: string) => `withTimeout(() => /[)]/.test(value), ${ms})`
    expect(spec(call('5_000'), call('60_000'))).toEqual(specHit)
    expect(namedTimeouts(call('60_000'))).toEqual([{ key: 'withTimeout(#', value: null }])
    expect(namedTimeouts('withTimeout(() => /[)]/.test(value))')).toEqual([])
    // Any `/` is a possible regex, so a division in the call is unreadable too: it can only over-escalate.
    expect(namedTimeouts('withTimeout(fn, 120 / 2)')).toEqual([
      { key: 'withTimeout(#', value: null },
    ])
    const returned = (ms: string) => `withTimeout(() => { return /[)]/.test(v) }, ${ms})`
    expect(spec(returned('5_000'), returned('60_000'))).toEqual(specHit)
    expect(spec('withTimeout(fn, 5_000)', 'withTimeout(fn, 5_000)')).toEqual([])
  })

  it('reads a declarator after a destructured require', () => {
    const line = (ms: string) => `const { helper } = require('./helper'), timeout = ${ms}`
    expect(spec(line('5_000'), line('60_000'))).toEqual(specHit)
    expect(spec(line('60_000'), line('5_000'))).toEqual([])
  })

  it('reads only the arguments of the timeout call', () => {
    const call = (ms: string) => `withTimeout(fn, ${ms}).then(() => run(1))`
    expect(namedTimeouts(call('60_000'))).toEqual([
      { key: 'withTimeout(fn,#).then(() => run(1))', value: 60000 },
    ])
    expect(spec(call('60_000'), call('5_000'))).toEqual([])
    expect(spec(call('5_000'), call('60_000'))).toEqual(specHit)
    expect(namedTimeouts('withTimeout(fn, 60_000')).toEqual([
      { key: 'withTimeout(fn,#', value: 60000 },
    ])
  })

  it('still reads a call with "timeout" in its name when an argument is a number', () => {
    expect(spec(undefined, 'withTimeout(fn, 60_000)')).toEqual(specHit)
    expect(spec(undefined, 'await withTimeout(() => run(1), 60 * 1000)')).toEqual(specHit)
    expect(spec('withTimeout(fn, 5_000)', 'withTimeout(fn, 60_000)')).toEqual(specHit)
    expect(spec('withTimeout(fn, 60_000)', 'withTimeout(fn, 5_000)')).toEqual([])
    expect(spec('withTimeout(fn, 5_000)', 'withTimeout(fn, ms)')).toEqual([])
    expect(namedTimeouts('withTimeout(() => run(1), 9, 60_000)')).toEqual([
      { key: 'withTimeout(() => run(1), 9,#)', value: 60000 },
    ])
    expect(namedTimeouts('withTimeout(fn, 60_000)')).toEqual([
      { key: 'withTimeout(fn,#)', value: 60000 },
    ])
  })

  it('hits an added test.slow() but not a removed or unchanged one', () => {
    expect(spec(undefined, 'test.slow()')).toEqual(specHit)
    expect(spec(undefined, "test.slow(browserName === 'firefox', 'slow')")).toEqual(specHit)
    expect(spec(undefined, 'test.describe.slow()')).toEqual(specHit)
    expect(spec('test.slow()', 'test.slow()')).toEqual(specHit)
    expect(spec('test.slow()', 'await page.goto(url)')).toEqual([])
    expect(spec(undefined, 'ctx.slow()')).toEqual([])
    expect(
      hitsFor('tradeoff', {
        path: 'e2e/a.spec.ts',
        start: 3,
        lines: ['   test.slow()', '+  await page.goto(url)'],
      }),
    ).toEqual([])
    expect(hitsFor('tradeoff', { path: 'src/a.ts', start: 3, lines: ['+  test.slow()'] })).toEqual(
      [],
    )
  })

  it('reads an export line for its code, not for "from" in a comment', () => {
    const change = (a: string, b: string) => spec(a, b)
    expect(
      change(
        'export const TEST_TIMEOUT = 30_000',
        'export const TEST_TIMEOUT = 60_000 // raised from 30_000',
      ),
    ).toEqual(specHit)
    expect(
      change(
        'export default { timeout: 30000 }',
        'export default { timeout: 60000 } // up from 30000',
      ),
    ).toEqual(specHit)
    expect(spec(undefined, "export { fooTimeout } from './x'")).toEqual([])
    expect(spec(undefined, "export type { fooTimeout } from './x'")).toEqual([])
    expect(spec(undefined, "export * as hookTimeout from './x'")).toEqual([])
  })

  it('reads the TestInfo forms reached through test.info() or testInfo', () => {
    expect(spec('test.info().setTimeout(30_000)', 'test.info().setTimeout(60_000)')).toEqual(
      specHit,
    )
    expect(spec('test.info().setTimeout(60_000)', 'test.info().setTimeout(30_000)')).toEqual([])
    expect(spec(undefined, 'testInfo.slow()')).toEqual(specHit)
    expect(spec(undefined, 'test.info().slow()')).toEqual(specHit)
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
