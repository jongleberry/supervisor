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

  it.each([
    ['a string', ['  setTimeout(() => {', "    const open = '('"]],
    ['a double-quoted string', ['  setTimeout(() => {', '    const open = "(("']],
    ['a template literal', ['  setTimeout(() => {', '    const open = `(`']],
    ['an escaped quote', ['  setTimeout(() => {', "    const open = '\\'('"]],
    ['a line comment', ['  setTimeout(() => {', '    // (see the docs']],
    ['a block comment', ['  setTimeout(() => {', '    /* ( */ go()']],
  ])('ignores a parenthesis in %s of a non-test call', (_name, open) => {
    expect(raise(open)).toEqual([])
  })

  it.each([
    ['a string', ["  it('x', async () => {", "    const open = '('"]],
    ['a line comment', ["  it('x', async () => {", '    // (see the docs']],
    ['a closing one in a string', ["  it('x', async () => {", "    const close = ')'"]],
    ['a block comment', ["  it('x', async () => {", '    /* (', '    ) ( */']],
    ['a template literal', ["  it('x', async () => {", '    const t = `', '(`']],
  ])('still flags a test call with a parenthesis in %s', (_name, open) => {
    expect(raise(open)).toEqual([`raises a timeout test/a.test.ts:${3 + open.length}`])
  })

  it.each([
    ['an unterminated block comment', ['  setTimeout(() => {', '    /* (']],
    ['an unterminated template literal', ['  setTimeout(() => {', '    const t = `']],
  ])('flags a hunk it cannot read: %s', (_name, open) => {
    expect(raise(open)).toEqual([`raises a timeout test/a.test.ts:${3 + open.length}`])
  })

  it('flags a number below an unterminated quote, which may close another call', () => {
    expect(raise(['  setTimeout(() => {', "    const s = 'x"])).toHaveLength(1)
  })
})
