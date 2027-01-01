import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf, hitsFor } from './helpers/diff.js'

const change = (before: string, after: string) =>
  hitsFor('tradeoff', { path: 'test/a.test.ts', start: 3, lines: [`-  ${before}`, `+  ${after}`] })
const hit = () => ['raises a timeout test/a.test.ts:3']

describe('a timeout outside code the parser read as JavaScript or TypeScript', () => {
  const answer = (path: string, ...lines: string[]) =>
    scanDiff(diffOf({ path, lines }), ['tradeoff']).map((hit) => hit.answer)

  it.each([
    ['testTimeout: 30,', 'testTimeout: 0,', ['uncertain']],
    ['testTimeout: 30,', 'testTimeout: 20,', []],
    ["run: 'vitest --timeout 5000',", "run: 'vitest --timeout 9000',", ['escalate']],
    ['// timeout: 5', '// timeout: 50', ['uncertain']],
  ])('reads %s -> %s on a line the parser could not read', (before, after, answers) => {
    const lines = ['   },', '   test: {', `-  ${before}`, `+  ${after}`, '     include: [']
    expect(answer('vitest.config.ts', ...lines)).toEqual(answers)
  })

  it.each([
    ['page.set_default_timeout(5000)', 'page.set_default_timeout(9000)', ['uncertain']],
    ['with_timeout(fn, 60)', 'with_timeout(fn, 90)', ['uncertain']],
    ['with_timeout(fn)', 'with_timeout(other)', []],
  ])('reads %s -> %s in Python', (before, after, answers) => {
    expect(answer('tests/test_a.py', `-  ${before}`, `+  ${after}`)).toEqual(answers)
  })
})

describe('a timeout whose value is a call', () => {
  it('is a timeout, unless the call is a spy', () => {
    expect(change('', 'const timeout = readLimit()')).toEqual(hit())
    expect(change('', "const timeout = vi.spyOn(AbortSignal, 'timeout')")).toEqual([])
  })
})

describe('code that only looks like a timeout', () => {
  it('ignores a spy on a timer (#459)', () => {
    expect(change('', "const timeoutSpy = vi.spyOn(globalThis, 'setTimeout')")).toEqual([])
  })

  it('escalates a timeout computed from an unreadable value (#459)', () => {
    const diff = diffOf({ path: 'test/a.test.ts', lines: ['+const timeout = cfg.ms * 2'] })
    expect(scanDiff(diff, ['tradeoff']).map(({ answer }) => answer)).toEqual(['escalate'])
  })

  it.each([
    ['ids.replace(/x/g, "")'],
    ['ids.replace("x", "")'],
    [`ids.replace(/\\(["'][/]\\)/g, "")`],
  ])('ignores the argument of a call nested in a test, after %s (#460)', (body) => {
    const lines = [
      " test('a', async () => {",
      '   await page.evaluate((ids) => {',
      `     ${body}`,
      '+  }, controls)',
      ' })',
    ]
    expect(hitsFor('tradeoff', { path: 'e2e/a.spec.ts', lines })).toEqual([])
  })

  it.each([
    ['a regular expression', `ids.replace(/\\(["'][/]\\)/g, "")`, 'escalate'],
    ['an unclosed slash', 'ids.replace(/x(, "")', 'uncertain'],
  ])('reports the argument of a test after %s (#460)', (_, body, answer) => {
    const lines = [" it('a', async () => {", `   ${body}`, '+}, LIMIT)']
    const hits = scanDiff(diffOf({ path: 'test/a.test.ts', lines }), ['tradeoff'])
    expect(hits.map((hit) => hit.answer)).toEqual([answer])
  })
})

describe('an option of an ordinary call in a config file', () => {
  it('escalates when its value is unreadable', () => {
    const lines = ['+  plugins: [reporter({ timeout: LONG })],']
    const hits = scanDiff(diffOf({ path: 'vitest.config.ts', lines }), ['tradeoff'])
    expect(hits.map(({ answer }) => answer)).toEqual(['escalate'])
  })
})
