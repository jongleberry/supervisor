import { describe, expect, it } from 'vitest'
import { inFixtureCall, WINDOW } from '../src/diffcheck/fixture-timeout.js'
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
    ["+  await waitFor(() => expect(x).toBe(1), { timeout: '30m' })"],
  ])('is asked, not escalated: %s', (line) => {
    expect(answersOf([line])).toEqual(['uncertain'])
  })

  it('escalates a raised value that has a removed counterpart', () => {
    const lines = ['-  makeClient({ timeout: 1000 })', '+  makeClient({ timeout: 9000 })']
    expect(answersOf(lines)).toEqual(['escalate'])
  })

  it('escalates another entry on the line that must escalate', () => {
    const line = '+  makeClient({ timeout: 1 }); vi.setConfig({ testTimeout: LONG })'
    expect(answersOf([line])).toEqual(['escalate'])
  })
})

describe('a timeout key in an object argument that opened on an earlier line', () => {
  it('asks about the reported fixture inside a test body', () => {
    const lines = [
      " it('dispatches', async () => {",
      '+  const io = createDispatchIo({',
      "+    owner: 'acme,other',",
      "+    timeout: '30m',",
      '+    wait,',
      '+  })',
      '   await run(io)',
      ' })',
    ]
    expect(answersOf(lines)).toEqual(['uncertain'])
  })

  it('asks when the call opened on a context line', () => {
    const lines = [' const io = createDispatchIo({', "+  timeout: '30m',", ' })']
    expect(answersOf(lines)).toEqual(['uncertain'])
  })

  it.each([
    [
      'a test options object',
      [" it('x', async () => {", '   await run()', ' }, {', '+  timeout: LONG,', ' })'],
    ],
    ['test.describe.configure', [' test.describe.configure({', '+  timeout: LONG,', ' })']],
    ['vi.setConfig', [' vi.setConfig({', '+  testTimeout: LONG,', ' })']],
    ['a hook', [' beforeEach(async () => {', ' }, {', '+  timeout: LONG,', ' })']],
    ['a call with no earlier line', ['+  timeout: LONG,']],
    ['an object assigned to a name', [' const options = {', '+  timeout: LONG,', ' }']],
    ['an unclosed string before it', [" const a = 'it's", '+  timeout: LONG,']],
  ])('still escalates %s', (_name, lines) => {
    expect(answersOf(lines)).toEqual(['escalate'])
  })

  it('escalates a key past the window with no call in range', () => {
    const filler = Array.from({ length: WINDOW + 2 }, (_, i) => ` const a${i} = ${i}`)
    const lines = [' makeClient({', ...filler, "+  timeout: '30m',", ' })']
    expect(answersOf(lines)).toEqual(['escalate'])
  })

  it('asks when the call is the last line inside the window', () => {
    const filler = Array.from({ length: WINDOW - 2 }, (_, i) => `   a${i}: ${i},`)
    const lines = [' makeClient({', ...filler, "+  timeout: '30m',", ' })']
    expect(answersOf(lines)).toEqual(['uncertain'])
  })

  it('ignores a comment line that holds a bracket or quote', () => {
    const lines = [" // it's { odd (", ' makeClient({', "+  timeout: '30m',", ' })']
    expect(answersOf(lines)).toEqual(['uncertain'])
  })
})

describe('a timeout in a runner position still escalates', () => {
  it.each([
    ["+  it('x', fn, { timeout: LONG })"],
    ["+  it('x', fn, { timeout: '30m' })"],
    ['+  vi.setConfig({ testTimeout: LONG })'],
    ['+  vi?.setConfig({ testTimeout: LONG })'],
    ['+  vi ?. setConfig({ testTimeout: LONG })'],
    ['+  vi .setConfig({ testTimeout: LONG })'],
    ['+  jest.setTimeout(LONG)'],
    ["+  test.use({ actionTimeout: 'x' })"],
    ["+  test.describe.configure({ timeout: 'x' })"],
    ["+  defineConfig({ timeout: 'x' })"],
    ["+  configureRunner({ timeout: 'x' })"],
    ["+  mergeConfig(base, { timeout: 'x' }).extend({ timeout: 'x' })"],
    ["+  base.extend({ timeout: 'x' })"],
    ["+  fixtures.use({ timeout: 'x' })"],
    ["+  beforeEach(() => run(), { timeout: 'x' })"],
    ["+  afterAll(() => run(), { timeout: 'x' })"],
    ["+  before(() => run(), { timeout: 'x' })"],
    ["+  after(() => run(), { timeout: 'x' })"],
    ["+  test.beforeAll(() => run(), { timeout: 'x' })"],
    ["+  .setup({ timeout: 'x' })"],
    ["+  make().setup({ timeout: 'x' })"],
    ["+  list[0].setup({ timeout: 'x' })"],
    ["+  test.each(rows)('x', fn, { timeout: 'x' })"],
    ['+  timeout: LONG,'],
    ['+  const options = { timeout: LONG }'],
    ['+  run([{ timeout: LONG }])'],
    ["+  if ({ timeout: 'x' }) run()"],
  ])('%s', (line) => {
    expect(answersOf([line])).toEqual(['escalate'])
  })

  it.each([
    [' vi.setConfig({', '+  testTimeout: LONG,'],
    [' vi?.setConfig({', '+  testTimeout: LONG,'],
    [' vi .setConfig({', '+  testTimeout: LONG,'],
  ])('%s then %s', (open, key) => {
    expect(answersOf([open, key])).toEqual(['escalate'])
  })

  it('escalates a fixture key in a non-test file', () => {
    const line = "+  run: x({ timeout: '30m' })"
    expect(answersOf([line], '.github/workflows/ci.yml')).toEqual(['escalate'])
  })
})

describe('inFixtureCall', () => {
  it.each([
    ["f({ a: 'x, timeout: 1", false],
    ['const a = { ', false],
    ['({ ', false],
    ['f(a, { ', true],
    ['f({ a: "\\"" }, { ', true],
    ["f({ '", true],
    ['f({ a: `x\ny` }, { ', true],
    ["f({ a: 'x\ny', ", false],
    ['f(', false],
    ['f([{ ', false],
  ])('%j is %s', (before, expected) => {
    expect(inFixtureCall(before)).toBe(expected)
  })
})
