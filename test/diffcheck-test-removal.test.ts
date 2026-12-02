import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf, hitsFor } from './helpers/diff.js'

const hits = (path: string, lines: string[]) => hitsFor('tradeoff', { path, lines, start: 3 })

describe('command flags are read, titles are not', () => {
  it.each([
    ['adds a retry', 'test/run.test.ts', "+  execSync('vitest run --retry 3')"],
    ['adds a retry', 'test/run.test.ts', "+  execa('playwright test --retries=2')"],
    ['adds a retry', 'tests/test_run.py', '+    subprocess.run("pytest --reruns 3")'],
    ['raises a timeout', 'test/run.test.ts', "+  execSync('vitest run --testTimeout 90000')"],
  ])('%s in %s', (rule, path, line) => {
    expect(hits(path, [line])).toContain(`${rule} ${path}:3`)
  })

  it.each([
    "+  it('retries 3 times', () => {})",
    '+  test.only("timeout 5000", () => {})',
    "+  describe('retry: 3', () => {})",
    "+  test.each(rows)('reruns 3', () => {})",
    "+  fit('retries: 2', () => {})",
  ])('stays clean for a title: %s', (line) => {
    expect(hits('test/a.test.ts', [line])).toEqual([])
  })
})

describe('tests left out of the run', () => {
  it.each([
    ['vitest.config.ts', "+    exclude: ['test/flaky.test.ts'],"],
    ['playwright.config.ts', "+  testIgnore: '**/flaky.spec.ts',"],
    ['jest.config.js', "+  testPathIgnorePatterns: ['/flaky/'],"],
    ['jest.config.js', "+  modulePathIgnorePatterns: ['/flaky/'],"],
    ['package.json', '+    "test": "pytest --deselect tests/test_a.py::test_flaky"'],
    ['package.json', '+    "test": "pytest --ignore=tests/flaky"'],
    ['package.json', '+    "test": "pytest --ignore tests/flaky"'],
    ['package.json', '+    "test": "pytest -k \\"not flaky\\""'],
    ['package.json', '+    "test": "jest --testPathIgnorePatterns flaky"'],
    ['pytest.ini', "+addopts = -k 'not flaky'"],
    ['pyproject.toml', '+exclude = ["tests/flaky"]'],
    ['setup.cfg', '+norecursedirs = flaky'],
    ['tests/conftest.py', '+collect_ignore = ["flaky.py"]'],
    ['.github/workflows/ci.yml', '+        run: pytest --ignore-glob=tests/flaky*'],
    ['.github/workflows/ci.yml', '+        run: vitest --exclude flaky'],
  ])('flags %s: %s', (path, line) => {
    expect(hits(path, [line])).toEqual([`excludes tests ${path}:3`])
  })

  it.each([
    ['tsconfig.json', '+  "exclude": ["dist"]'],
    ['src/a.ts', "+  exclude: ['x'],"],
    ['test/a.test.ts', "+  const exclude = ['x']"],
    ['package.json', '+    "install": "pnpm install --ignore-scripts"'],
    ['package.json', '+    "test": "pytest -k smoke"'],
    ['vitest.config.ts', "-    exclude: ['test/flaky.test.ts'],"],
  ])('stays clean in %s: %s', (path, line) => {
    expect(hits(path, [line])).toEqual([])
  })
})

describe('tests deleted', () => {
  it.each([
    ['test/a.test.ts', "-  it('works', () => {"],
    ['test/a.test.ts', "-describe('suite', () => {"],
    ['test/a.test.ts', "-  test.each(rows)('case', () => {"],
    ['test/a.test.ts', '-  it.each`a'],
    ['test/a.test.ts', "-  xit('works', () => {"],
    ['tests/test_a.py', '-def test_flaky():'],
    ['tests/test_a.py', '-async def test_flaky():'],
    ['pkg/a_test.go', '-func TestFlaky(t *testing.T) {'],
    ['pkg/a_test.go', '-func (s *Suite) TestFlaky() {'],
    ['src/a.spec.rs', '-#[test]'],
    ['src/a.spec.rs', '-#[tokio::test]'],
    ['test/A.java', '-  @Test'],
    ['test/A.cs', '-  [Fact]'],
  ])('flags a removed opener in %s: %s', (path, line) => {
    expect(hits(path, [line])).toEqual([`removes a test ${path}:3`])
  })

  it('flags a deleted test file once, with no line', () => {
    const diff = diffOf({
      path: 'test/a.test.ts',
      status: 'deleted',
      lines: ["-it('a', () => {})", "-it('b', () => {})"],
    })
    expect(scanDiff(diff, ['tradeoff'])).toEqual([
      { check: 'tradeoff', rule: 'removes a test', file: 'test/a.test.ts', answer: 'escalate' },
    ])
    expect(hitsFor('tradeoff', { path: 'test/b.test.ts', status: 'deleted' })).toEqual([
      'removes a test test/b.test.ts',
    ])
  })

  it('flags a test file moved out of the test paths', () => {
    const file = { path: 'src/a.ts', from: 'test/a.test.ts', status: 'renamed' as const }
    expect(hitsFor('tradeoff', file)).toEqual(['removes a test src/a.ts'])
  })

  it('flags a test file renamed to a docs path', () => {
    for (const path of ['docs/auth.md', 'test/auth.md']) {
      const file = { path, from: 'test/auth.test.ts', status: 'renamed' as const }
      expect(hitsFor('tradeoff', file)).toEqual([`removes a test ${path}`])
    }
  })

  it('does not read the lines of a docs file that is modified in place', () => {
    const lines = ["-it('a', () => {})"]
    expect(hits('test/auth.md', lines)).toEqual([])
  })

  it('stays clean for a renamed test file and a deleted non-test file', () => {
    const file = { path: 'test/b.test.ts', from: 'test/a.test.ts', status: 'renamed' as const }
    expect(hitsFor('tradeoff', file)).toEqual([])
    expect(hitsFor('tradeoff', { path: 'src/a.ts', status: 'deleted' })).toEqual([])
  })

  it('stays clean for a moved test, whose opener is removed and added in the same file', () => {
    const lines = ["-it('a', () => {})", ' x', "+it('a', () => {})"]
    expect(hits('test/a.test.ts', lines)).toEqual([])
  })

  it('flags a moved test only as often as it was added back', () => {
    const lines = ["-it('a', () => {})", ' x', "-it('a', () => {})", ' y', "+it('a', () => {})"]
    expect(hits('test/a.test.ts', lines)).toEqual(['removes a test test/a.test.ts:5'])
  })

  it('stays clean for a test edited in place, such as a new title', () => {
    const lines = ["-it('a', () => {})", "+it('b', () => {})"]
    expect(hits('test/a.test.ts', lines)).toEqual([])
  })

  it('flags a Python test replaced by a different one elsewhere in the file', () => {
    const lines = ['-def test_a():', ' x', '+def test_b():']
    expect(hits('tests/test_a.py', lines)).toEqual(['removes a test tests/test_a.py:3'])
  })

  it('flags a test replaced by a different one elsewhere in the file', () => {
    const lines = ["-it('a', () => {})", ' x', "+it('b', () => {})"]
    expect(hits('test/a.test.ts', lines)).toEqual(['removes a test test/a.test.ts:3'])
  })

  it.each([
    ['test/a.test.ts', '-  expect(a).toBe(1)'],
    ['test/a.test.ts', '-  test.describe.configure({ mode: "x" })'],
    ['src/a.ts', "-  it('works', () => {"],
    ['docs/tests/a.md', "-it('works', () => {"],
  ])('stays clean for %s: %s', (path, line) => {
    expect(hits(path, [line])).toEqual([])
  })

  it('shows the removed line in the hit text', () => {
    const diff = diffOf({ path: 'test/a.test.ts', lines: ["-it('a', () => {})"] })
    expect(scanDiff(diff, ['tradeoff'])[0]?.text).toBe("-it('a', () => {})")
  })
})
