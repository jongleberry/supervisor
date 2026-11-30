import { describe, expect, it } from 'vitest'
import { hitsFor } from './helpers/diff.js'

const raise = (open: string[], from = 1000, to = 2000, path = 'test/a.test.ts') =>
  hitsFor('tradeoff', {
    path,
    start: 3,
    lines: [...open.map((line) => ` ${line}`), `-  }, ${from})`, `+  }, ${to})`],
  })

describe('a multiline call that ends in `}, N)`', () => {
  it.each([
    ['setTimeout', ['  setTimeout(() => {', '    done()']],
    ['setInterval', ['  const id = setInterval(() => {', '    tick()']],
    ['waitFor', ['  await waitFor(() => {', '    expect(ready()).toBe(true)']],
    ['a timer nested in a test', ["  it('x', () => {", '    setTimeout(() => {', '      go()']],
    ['a call with a nested call', ['  setTimeout(() => {', '    go(', '      1)']],
  ])('is not a raised test timeout for %s', (_name, open) => {
    expect(raise(open)).toEqual([])
  })

  it.each([
    ['it', ["  it('x', async () => {", '    await run()']],
    ['test.skip-free test', ["  test('x', async () => {", '    await run()']],
    ['describe', ["  describe('x', () => {", '    run()']],
    ['a hook', ['  beforeAll(async () => {', '    await run()']],
    ['it.each', ['  it.each([1, 2])("x %d", async (n) => {', '    await run(n)']],
    ['a call with a nested call', ["  it('x', async () => {", '    run(', '      1)']],
  ])('is a raised test timeout for %s', (_name, open) => {
    expect(raise(open)).toEqual([`raises a timeout test/a.test.ts:${3 + open.length}`])
  })

  it('flags a closing line whose opener is outside the hunk', () => {
    expect(raise(['    await run()'])).toEqual(['raises a timeout test/a.test.ts:4'])
  })
})
