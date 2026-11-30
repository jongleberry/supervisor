import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf, hitsFor } from './helpers/diff.js'

const hits = (path: string, lines: string[]) => hitsFor('tradeoff', { path, lines, start: 3 })

describe('flake-fix trade-off detector', () => {
  it.each([
    ['adds a retry', 'test/a.test.ts', ['+  test.describe.configure({ retries: 2 })']],
    ['adds a retry', 'vitest.config.ts', ['+  retry: 3,']],
    ['adds a retry', 'src/a.spec.ts', ['+  vi.retryTimes(2)']],
    ['adds a retry', 'test/a.ts', ['+  await retry(() => fetchIt())']],
    ['adds a retry', 'package.json', ['+    "test": "pytest --reruns 2"']],
    ['adds a retry', '.github/workflows/ci.yml', ['+      - uses: nick-fields/retry@abc']],
    ['adds a skip', 'test/a.test.ts', ["+  it.skip('flaky', () => {})"]],
    ['adds a skip', 'test/a.test.ts', ["+  xit('flaky', () => {})"]],
    ['adds a skip', 'tests/test_a.py', ['+@pytest.mark.skip(reason="flaky")']],
    ['adds a skip', 'pkg/a_test.go', ['+	t.Skip("flaky")']],
    ['adds a skip', 'test/a.test.ts', ["+  it('x', { skip: true }, () => {})"]],
    ['adds a retry', 'package.json', ['+  "retries": 2']],
    ['adds a skip', 'test/cases.test.ts', ['+  "skip": true']],
    ['serialises a suite', 'jest.config.json', ['+  "maxWorkers": 1']],
    ['serialises a suite', 'vitest.config.ts', ["+  'fileParallelism': false"]],
    ['serialises a suite', 'package.json', ['+    "test": "jest --runInBand"']],
    ['serialises a suite', 'jest.config.js', ['+  maxWorkers: 1,']],
    ['serialises a suite', 'playwright.config.ts', ['+  workers: 1,']],
    ['serialises a suite', 'vitest.config.ts', ['+  fileParallelism: false,']],
    ['serialises a suite', 'test/a.test.ts', ["+  test.describe.configure({ mode: 'serial' })"]],
    ['serialises a suite', 'test/a.test.ts', ['+  describe.serial("x", () => {})']],
    [
      'serialises a suite',
      '.github/workflows/ci.yml',
      ['+        run: cargo test -- --test-threads=1'],
    ],
  ])('%s in %s', (rule, path, lines) => {
    expect(hits(path, lines)).toContain(`${rule} ${path}:3`)
  })

  it.each([
    ['vitest.config.ts', ['-  testTimeout: 5_000,', '+  testTimeout: 30_000,']],
    ['test/a.test.ts', ['-  it("x", fn, 2000) // timeout', '+  it("x", fn, 20000) // timeout']],
    ['.github/workflows/ci.yml', ['-    timeout-minutes: 10', '+    timeout-minutes: 25']],
  ])('flags a raised timeout in %s', (path, lines) => {
    expect(hits(path, lines)).toEqual([`raises a timeout ${path}:3`])
  })

  it('pairs a raised timeout with its own old line, not the next one by position', () => {
    const lines = ['-  timeout: 10', '-  hookTimeout: 5', '+  hookTimeout: 9', '+  other: 1']
    expect(hits('test/a.test.ts', lines)).toEqual(['raises a timeout test/a.test.ts:3'])
  })

  it('names the old line for a raised timeout', () => {
    const lines = ['-  timeout: 10', '+  timeout: 20']
    const [hit] = scanDiff(diffOf({ path: 'test/a.test.ts', lines }), ['tradeoff'])
    expect(hit?.text).toBe('+timeout: 20 (was: timeout: 10)')
  })

  it.each([
    ['a lowered timeout', 'vitest.config.ts', ['-  testTimeout: 30000,', '+  testTimeout: 5000,']],
    [
      'an unchanged timeout',
      'vitest.config.ts',
      ['-  testTimeout: 5000, // a', '+  testTimeout: 5000, // b'],
    ],
    ['mixed numbers', 'test/a.ts', ['-  timeout: [10, 20]', '+  timeout: [30, 5]']],
    ['another timeout key', 'test/a.ts', ['-  timeout: 10', '+  hookTimeout: 20']],
    ['a new timeout with no old one', 'test/a.ts', ['+  timeout: 20']],
    ['a removed retry', 'vitest.config.ts', ['-  retry: 3,']],
    ['retries set to zero', 'playwright.config.ts', ['+  retries: 0,']],
    ['a retry call of zero', 'test/a.ts', ['+  retry(0)']],
    ['workers raised', 'playwright.config.ts', ['+  workers: 4,']],
    ['parallel files', 'vitest.config.ts', ['+  fileParallelism: true,']],
    ['the word skipped', 'test/a.test.ts', ['+  // skipped before, runs now']],
    ['a retry dependency', 'package.json', ['+    "p-retry": "^6.0.0"']],
    ['production code', 'src/client.ts', ['+  retries: 3,', "+  it.skip('x')"]],
    ['docs', 'test/README.md', ['+Set retries: 3 and workers: 1.']],
  ])('does not hit on %s', (_name, path, lines) => {
    expect(hits(path, lines)).toEqual([])
  })
})
