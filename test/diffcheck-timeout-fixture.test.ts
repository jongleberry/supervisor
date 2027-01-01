import { describe, expect, it } from 'vitest'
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
  ])('still escalates %s', (_name, lines) => {
    expect(answersOf(lines)).toEqual(['escalate'])
  })

  it('asks however far above the call opened', () => {
    const filler = Array.from({ length: 200 }, (_, i) => `   a${i}: ${i},`)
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

  it('asks about a fixture key in a file no parser reads', () => {
    const line = "+  run: x({ timeout: '30m' })"
    expect(answersOf([line], '.github/workflows/ci.yml')).toEqual(['uncertain'])
  })
})

describe('code the hunk cuts off or the parser cannot read is asked about', () => {
  it.each([
    ['a chain whose start is above the hunk', ["+  .setup({ timeout: 'x' })"]],
    ['an unclosed string before it', [" const a = 'it's", '+  timeout: LONG,']],
    ['an unclosed string on the line', ["+  name: 'a, timeout: 100"]],
    ['a closing line whose opener is above', ['   await run()', '-  }, 1000)', '+  }, 30000)']],
  ])('%s', (_name, lines) => {
    expect(answersOf(lines)).toEqual(['uncertain'])
  })

  it('shows the classifier the line a raise replaced', () => {
    const lines = ['   await run()', '-  }, 1000)', '+  }, 30000)']
    const [hit] = scanDiff(diffOf({ path: 'test/a.test.ts', lines }), ['tradeoff'])
    expect(hit!.context).toEqual(['   await run()', '-  }, 1000)', '+  }, 30000)'])
  })
})

it('asks about a raise in a hunk that holds the end of one suite and the start of the next', () => {
  const lines = [
    '     })',
    '   })',
    ' })',
    " describe('b', () => {",
    "-  it('x', { timeout: 5000 }, async () => {",
    "+  it('x', { timeout: 9000 }, async () => {",
    '     await run(',
  ]
  expect(answersOf(lines)).toEqual(['uncertain'])
})
