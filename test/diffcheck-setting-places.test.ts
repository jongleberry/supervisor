import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const hitsOf = (path: string, ...lines: string[]) => scanDiff(diffOf({ path, lines }), ['tradeoff'])
const found = (path: string, ...lines: string[]) =>
  hitsOf(path, ...lines).map(({ rule, line, answer }) => `${rule} ${line} ${answer}`)
const edit = (path: string, before: string, after: string) => found(path, `-${before}`, `+${after}`)

const TEST = 'test/a.test.ts'
const CONFIG = 'vitest.config.ts'

describe('a flag inside a string', () => {
  it.each([
    ['--timeout 5000', '--timeout 9000', 'raises a timeout 2 escalate'],
    ['--retry 1', '--retry 3', 'adds a retry 2 escalate'],
  ])('is read on a later line of a template: %s -> %s', (before, after, hit) => {
    const lines = [' execSync(`vitest', `-  ${before}`, `+  ${after}`, ' `)']
    expect(found(TEST, ...lines)).toEqual([hit])
  })

  it('is not read in the title of a test', () => {
    expect(found(TEST, "+it('supports --retry 3', () => {})")).toEqual([])
    expect(found(TEST, "+it.each(rows)('takes --timeout 9000', (row) => {})")).toEqual([])
    expect(found(TEST, "+execSync('vitest --retry 3')")).toEqual(['adds a retry 1 escalate'])
  })
})

describe('a setting whose value is on an unchanged line', () => {
  it.each([
    ['vitest.config.ts', ' a({', '  unused:', '  testTimeout:', '    60000,', ' })'],
    [TEST, ' ', 'configure(', 'jest.setTimeout(', '  60000,', ' )'],
  ])('is a hit in %s when its name or call changes', (path, open, before, after, value, close) => {
    expect(found(path, open, `-${before}`, `+${after}`, ` ${value}`, close)).toEqual([
      'raises a timeout 2 uncertain',
    ])
  })

  it.each([
    ['configure(', 'jest.retryTimes(', '  2,', ' )'],
    ['run({ attempts:', 'run({ retries:', '  2,', ' })'],
  ])('is an added retry: %s -> %s', (before, after, value, close) => {
    expect(found(TEST, `-${before}`, `+${after}`, ` ${value}`, close)).toEqual([
      'adds a retry 1 escalate',
    ])
  })

  it('is not a hit when only the title of its test changes', () => {
    const lines = [
      "-it('a', async () => {",
      "+it('b', async () => {",
      '   await run()',
      ' }, 60_000)',
    ]
    expect(found(TEST, ...lines)).toEqual([])
  })

  it('is one hit when its name and value both change', () => {
    const lines = ['-jest.setTimeout(', '-  5000,', '-)', '+vi.setTimeout(', '+  9000,', '+)']
    expect(found(TEST, ...lines)).toEqual(['raises a timeout 2 escalate'])
  })
})

describe('two settings on one line', () => {
  it.each([
    [TEST, (a: number, b: number) => `run({ a: { retries: ${a} }, b: { retries: ${b} } })`],
    ['playwright.config.ts', (a: number, b: number) => `x([{ timeout: ${a} }, { timeout: ${b} }])`],
    ['tests/test_a.py', (a: number, b: number) => `x([{"timeout": ${a}}, {"timeout": ${b}}])`],
  ])('do not prove each other in %s', (path, line) => {
    expect(edit(path, line(5, 1), line(1, 5))).toHaveLength(1)
    expect(edit(path, line(5, 5), line(3, 3))).toEqual([])
  })
})

describe('a value that is easy to misread', () => {
  it('does not add a string to a number', () => {
    const set = (sum: string) => `jest.setTimeout((${sum}) * 1)`
    expect(edit(TEST, set("'1000' + 5"), set("'100' + 50"))).toEqual([
      'raises a timeout 1 escalate',
    ])
    expect(edit(TEST, set("5 + ('100')"), set("50 + ('10')"))).toEqual([
      'raises a timeout 1 escalate',
    ])
  })

  it('does not report a disabled retry before a comment', () => {
    const cut = (after: string) =>
      found(CONFIG, '   },', '   test: {', '-  retry: 2,', `+  ${after}`, '     include: [')
    expect(cut('retry: false,')).toEqual([])
    expect(cut('retry: false, // disabled')).toEqual([])
  })

  it('shows the classifier the call it replaces', () => {
    const lines = ['-    with_timeout(task, 1000)', '+    with_timeout(task, 9000)']
    expect(hitsOf('tests/test_a.py', ...lines)[0]).toMatchObject({
      answer: 'uncertain',
      context: lines,
    })
  })
})

describe('code around a timeout', () => {
  it('is not one when it is a spy of any name (#459)', () => {
    expect(found(TEST, "+const limitTimeout = jest.spyOn(global, 'setTimeout')")).toEqual([])
  })

  it.each([["/[/(]'/"], ['a / b'], ['/"/g']])(
    'does not hide a raise on the last line of its test, after %s (#460)',
    (code) => {
      const lines = [" it('x', async () => {", `   use(${code})`, '-}, 5_000)', '+}, 60_000)']
      expect(found(TEST, ...lines)).toEqual(['raises a timeout 3 escalate'])
    },
  )
})

describe('a value in a string that is not a plain number', () => {
  it.each([
    ['run(`RETRIES=${count} npx playwright test`)', ['adds a retry 1 escalate']],
    ["run('RETRIES=$COUNT npx playwright test')", ['adds a retry 1 escalate']],
    [`run('RETRIES="3" npx playwright test')`, ['adds a retry 1 escalate']],
    [`write('{"retries": 3}')`, ['adds a retry 1 escalate']],
    [String.raw`write("{\"retries\": 3}")`, ['adds a retry 1 escalate']],
    ['run(`PLAYWRIGHT_TIMEOUT=${ms} npx playwright test`)', ['raises a timeout 1 uncertain']],
    ["run('PLAYWRIGHT_TIMEOUT=$MS npx playwright test')", ['raises a timeout 1 uncertain']],
    [String.raw`write("{\"timeout\": 3}")`, ['raises a timeout 1 uncertain']],
    ["run('npm ci &&RETRIES=$COUNT npm test')", ['adds a retry 1 escalate']],
    ['fetch(`/jobs?page=1&retry=${n}`)', []],
    ["log('retry: failed')", []],
    ["log('retry (3 left)')", []],
    ["log('timeout: failed')", []],
  ])('is reported when it is a number or a variable: %s', (line, hits) => {
    expect(found(TEST, `+${line}`)).toEqual(hits)
  })

  it('is compared with the value it replaces', () => {
    const [low, high] = [
      String.raw`write("{\"retries\": 3}")`,
      String.raw`write("{\"retries\": 5}")`,
    ]
    expect(edit(TEST, high, low)).toEqual([])
    expect(edit(TEST, low, high)).toEqual(['adds a retry 1 escalate'])
  })
})
