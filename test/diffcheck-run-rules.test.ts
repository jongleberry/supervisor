import { describe, expect, it } from 'vitest'
import { hitsFor } from './helpers/diff.js'

const TEST = 'test/a.test.ts'
const CONFIG = 'vitest.config.ts'
const hits = (path: string, lines: string[]) => hitsFor('tradeoff', { path, lines, start: 3 })

describe('skips, serialised suites and exclusions in source code', () => {
  it.each([
    ['adds a skip', TEST, ["+  test.describe.skip('x', () => {})"]],
    ['adds a skip', TEST, ["+  it.skip.each(rows)('x %s', () => {})"]],
    ['adds a skip', TEST, ["+  xit.each(rows)('x %s', () => {})"]],
    ['adds a skip', TEST, ['+  const maybe = process.env.CI ? it.skip : it']],
    ['adds a skip', TEST, ["+  it('x', { skip: `slow` }, () => {})"]],
    ['adds a skip', TEST, ["+  it('x', { skip: true && isCI }, () => {})"]],
    ['adds a skip', TEST, ["+  it('x', { skip: 'slow on ' + os }, () => {})"]],
    ['adds a skip', TEST, ["+  it('x', { skip: 'slow'.concat(why) }, () => {})"]],
    ['serialises a suite', CONFIG, ['+  workers: 1!,']],
    ['serialises a suite', CONFIG, ['+  workers: 1 || cores,']],
    ['serialises a suite', CONFIG, ['+  fullyParallel: false && isCI,']],
    ['serialises a suite', CONFIG, ['+  workers: (1 as number),']],
    ['serialises a suite', CONFIG, ["+  maxWorkers: '1',"]],
    ['serialises a suite', CONFIG, ['+  singleThread: true,']],
    ['serialises a suite', CONFIG, ['+  config.fullyParallel = false']],
    ['serialises a suite', TEST, ["+  test.describe.configure({ mode: 'serial' as const })"]],
    ['serialises a suite', TEST, ['+  const suite = test.describe.serial']],
    ['serialises a suite', 'test/run.ts', ["+  spawn('jest --runInBand')"]],
    ['serialises a suite', TEST, ['+  run(`jest --maxWorkers=1`)']],
    ['serialises a suite', TEST, ["+  run('max_workers=1 pytest')"]],
    ['excludes tests', CONFIG, ["+  command: 'jest --modulePathIgnorePatterns=slow',"]],
    ['excludes tests', CONFIG, ["+  exclude: ['**/slow.test.ts'],"]],
    ['excludes tests', CONFIG, ["+  'testIgnore': /slow/,"]],
    ['excludes tests', 'playwright.config.ts', ["+  command: 'vitest --exclude slow',"]],
  ])('%s in %s: %j', (rule, path, lines) => {
    expect(hits(path, lines)).toEqual([`${rule} ${path}:3`])
  })

  it('reports the changed line of a chain or setting that spans lines', () => {
    expect(hits(TEST, [' it', "+  .skip('x', () => {})"])).toEqual([`adds a skip ${TEST}:4`])
    expect(hits(CONFIG, [' export default {', '   workers:', '-    4,', '+    1,', ' }'])).toEqual([
      `serialises a suite ${CONFIG}:5`,
    ])
  })

  it.each([
    ['a comment', TEST, ["+  // it.skip('x') with workers: 1 and --runInBand"]],
    ['a trailing comment', CONFIG, ['+  name: 1, // exclude: [] and fileParallelism: false']],
    ['a title', TEST, ["+  it('runs it.skip( with --runInBand', () => {})"]],
    [
      'code held in a string',
      TEST,
      ['+  const source = "it.skip(1); ({ skip: true, workers: 1 })"'],
    ],
    ['a type', CONFIG, ['+interface Options { exclude: string[]; workers: 1 }']],
    ['a sum above one', CONFIG, ['+  workers: 1 + 3,']],
    ['a skip that is off', TEST, ["+  it('x', { skip: false }, () => {})"]],
    ['a count of rows to skip', TEST, ['+  list({ skip: 10 })']],
    ['another mode', TEST, ["+  test.describe.configure({ mode: 'parallel' })"]],
    ['a property named serial', TEST, ['+  expect(device.serial).toBe(id)']],
    ['an exclude in a test', TEST, ["+  scan({ exclude: ['a'] })"]],
  ])('does not hit on %s', (_name, path, lines) => {
    expect(hits(path, lines)).toEqual([])
  })

  it('matches a line it could not parse as text', () => {
    expect(hits(TEST, ["+  it.skip('x', () => { ]] )"])).toEqual([`adds a skip ${TEST}:3`])
  })
})
