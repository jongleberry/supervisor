import { expect, it, vi } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

// A platform with no prebuilt parser, such as 32-bit Linux.
vi.mock('@ast-grep/napi', async (original) => ({
  ...(await original<typeof import('@ast-grep/napi')>()),
  registerDynamicLanguage: () => {
    throw new Error('No parser found')
  },
}))

it('asks about every removal once when the grammars cannot be loaded', () => {
  const lines = ['-x = 1', '-y = 2', '+x = 1', ' ', '-def test_a():', ' ', '+z = 3']
  const hits = scanDiff(diffOf({ path: 'tests/test_a.py', lines }), ['tradeoff'])
  expect(hits.map(({ rule, line, answer }) => [rule, line, answer])).toEqual([
    ['removes a test', 1, 'uncertain'],
    ['removes a test', 4, 'uncertain'],
  ])
  expect(hits[0]!.context![1]).toMatch(/old lines 1 to 2,/)
})

it('still reads JavaScript and TypeScript', () => {
  const lines = ['-const a = 1', ' ', "-it('a', fn)"]
  expect(scanDiff(diffOf({ path: 'test/a.test.ts', lines }), ['tradeoff'])).toHaveLength(1)
})

it('reports an rm of a temp path, which nothing proves without the grammar', () => {
  const lines = ['+tmp=$(mktemp)', '+rm -rf "$tmp"']
  expect(scanDiff(diffOf({ path: 'run.sh', lines }), ['always-human'])).toHaveLength(1)
})

it('matches the text of settings when the grammars cannot be loaded', () => {
  const lines = ['+@pytest.mark.skip', '+get(retries=3)', '+get(timeout=60)']
  const hits = scanDiff(diffOf({ path: 'tests/test_a.py', lines }), ['tradeoff'])
  expect(hits.map(({ rule }) => rule)).toEqual(['adds a skip', 'adds a retry', 'raises a timeout'])
})

it.each([
  ['package.json', '+"test": "jest --retries=3", // timeout: 60', ['adds a retry']],
  ['pyproject.toml', '+retries = 3 # timeout = 60', ['adds a retry', 'raises a timeout']],
  ['tests/run.sh', '+jest --retries=3 # timeout=60', ['adds a retry', 'raises a timeout']],
])('reads only JSON without the grammars: %s', (path, line, rules) => {
  const hits = scanDiff(diffOf({ path, lines: [line] }), ['tradeoff'])
  expect(hits.map(({ rule }) => rule)).toEqual(rules)
})
