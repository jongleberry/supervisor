import { describe, expect, it } from 'vitest'
import { inFixtureCall } from '../src/diffcheck/fixture-timeout.js'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const answersOf = (lines: string[], path = 'test/a.test.ts') =>
  scanDiff(diffOf({ path, lines, start: 10 }), ['tradeoff']).map((hit) => hit.answer)

describe('a timeout key in an ordinary call on the same line', () => {
  it.each([
    ["+  createDispatchIo({ owner: 'acme,other', timeout: '30m', wait }),"],
    ['+  makeClient({ owner: "acme", timeout: 60_000 })'],
    ['+  const io = await build(1, { timeout: LONG })'],
    ["+  helper.create({ 'timeout': '30m' })"],
  ])('is asked, not escalated: %s', (line) => {
    expect(answersOf([line])).toEqual(['uncertain'])
  })

  it('escalates a raised value that has a removed counterpart', () => {
    const lines = ['-  makeClient({ timeout: 1000 })', '+  makeClient({ timeout: 9000 })']
    expect(answersOf(lines)).toEqual(['escalate'])
  })

  it('escalates another entry on the line that must escalate', () => {
    expect(
      answersOf(['+  makeClient({ timeout: 1 }); vi.setConfig({ testTimeout: LONG })']),
    ).toEqual(['escalate'])
  })
})

describe('a timeout in a runner position still escalates', () => {
  it.each([
    ["+  it('x', fn, { timeout: LONG })"],
    ["+  it('x', fn, { timeout: '30m' })"],
    ['+  vi.setConfig({ testTimeout: LONG })'],
    ['+  jest.setTimeout(LONG)'],
    ["+  test.use({ actionTimeout: 'x' })"],
    ["+  test.describe.configure({ timeout: 'x' })"],
    ["+  defineConfig({ timeout: 'x' })"],
    ["+  configureRunner({ timeout: 'x' })"],
    ["+  test.each(rows)('x', fn, { timeout: 'x' })"],
    ['+  timeout: LONG,'],
    ['+  makeClient({'],
    ['+  const options = { timeout: LONG }'],
    ['+  run([{ timeout: LONG }])'],
  ])('%s', (line) => {
    const answers = answersOf([line])
    expect(answers.every((answer) => answer === 'escalate')).toBe(true)
  })

  it('escalates a fixture key in a non-test file', () => {
    expect(answersOf(["+  run: x({ timeout: '30m' })"], '.github/workflows/ci.yml')).toEqual([
      'escalate',
    ])
  })
})

describe('inFixtureCall', () => {
  it('is false for an unclosed string, an object with no call and a call with no name', () => {
    expect(inFixtureCall("f({ a: 'x, timeout: 1", 20)).toBe(false)
    expect(inFixtureCall('const a = { timeout: 1 }', 12)).toBe(false)
    expect(inFixtureCall('({ timeout: 1 })', 4)).toBe(false)
    expect(inFixtureCall('f(a, { timeout: 1 })', 8)).toBe(true)
    expect(inFixtureCall('f({ a: "\\"" }, { timeout: 1 })', 20)).toBe(true)
  })
})
