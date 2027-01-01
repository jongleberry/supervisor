import { expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const PACKAGE = 'package.json'
const JEST = 'jest.config.json'
const TOML = 'pyproject.toml'
const SCRIPT = '.github/actions/test/run.sh'
const NO_EXTENSION = '.github/actions/test/run'

const RETRY = 'adds a retry'
const TIMEOUT = 'raises a timeout'
const SKIP = 'adds a skip'
const SERIAL = 'serialises a suite'
const EXCLUDE = 'excludes tests'

const found = (path: string, lines: string[]) =>
  scanDiff(diffOf({ path, lines }), ['tradeoff']).map(
    ({ rule, line, answer }) => `${rule} at ${line}: ${answer}`,
  )

it.each([
  [RETRY, PACKAGE, '    "test": "playwright test --retries=3",'],
  [RETRY, JEST, '  "retries": 3'],
  [RETRY, TOML, 'retries = 3'],
  [RETRY, TOML, 'max-attempts = 3'],
  [RETRY, TOML, 'addopts = "--reruns 3"'],
  [RETRY, SCRIPT, 'RETRIES=5 npx playwright test'],
  [RETRY, SCRIPT, '  --retries 3 \\'],
  [RETRY, NO_EXTENSION, 'npx playwright test --retries=3'],
  [TIMEOUT, PACKAGE, '    "test": "jest --testTimeout=60000"'],
  [TIMEOUT, JEST, '  "testTimeout": 60000,'],
  [TIMEOUT, TOML, 'slow-timeout = { period = "60s" }'],
  [TIMEOUT, TOML, '"timeout" = 60'],
  [TIMEOUT, SCRIPT, 'timeout 600 npm test'],
  [SKIP, JEST, '  "skip": true'],
  [SKIP, TOML, 'skip = true'],
  [SERIAL, PACKAGE, '    "test": "jest --runInBand"'],
  [SERIAL, JEST, '  "maxWorkers": 1,'],
  [SERIAL, TOML, 'workers = 1'],
  [SERIAL, SCRIPT, 'npx jest --maxWorkers=1'],
  [EXCLUDE, JEST, '  "testPathIgnorePatterns": ["slow"]'],
  [EXCLUDE, TOML, 'norecursedirs = ["slow"]'],
  [EXCLUDE, PACKAGE, '    "test": "vitest --exclude slow"'],
])('asks whether it %s in %s: %s', (rule, path, text) => {
  expect(found(path, [`+${text}`])).toEqual([`${rule} at 1: uncertain`])
})

it.each([
  ['a comment', JEST, ['+  // "retries": 3, timeout: 60']],
  ['a comment', TOML, ['+# retries = 3, timeout = 60']],
  ['a comment', SCRIPT, ['+# retries=3 --timeout 60 --runInBand']],
  ['a comment after a command', SCRIPT, ['+npm test # --retries=3']],
  ['a lowered value', JEST, ['-  "testTimeout": 9000,', '+  "testTimeout": 5000']],
  ['a lowered value', TOML, ['-retries = 3', '+retries = 2']],
  ['a lowered value', SCRIPT, ['-jest --testTimeout=9000', '+jest --testTimeout=5000']],
  ['a package name', PACKAGE, ['+    "async-retry": "^1.3.3",', '+    "test-exclude": {}']],
  ['words in a string', TOML, ['+contains = ["reading ", "timeout:"]']],
])('finds nothing in %s in %s: %j', (_, path, lines) => {
  expect(found(path, lines)).toEqual([])
})

it.each([
  ['an array cut off above', TOML, ['+  "--retries=3",', '   "-x",', ' ]'], 1],
  ['an array cut off below', TOML, [' addopts = [', '+  "--retries=3",'], 2],
  ['a string cut off above', TOML, ['+--retries=3', ' """', ' x = 1'], 1],
  ['an object cut off above', JEST, [' 3,', '+  "retries": 3', ' }'], 2],
  ['a glob that looks like a comment', JEST, [' "a": "**/*.ts",', '+"retries": 3, "b": "/*"'], 2],
  ['a here-document', SCRIPT, [' cat <<EOF', '+retries: 3', ' EOF'], 2],
  ['code in a quote', SCRIPT, [" node -e '", '+const retries = 3', " '"], 2],
  ['a # in a string', SCRIPT, [' ', '+run "a # b" --retries=3 # why'], 2],
])('reads a hunk with %s in %s', (_, path, lines, at) => {
  expect(found(path, lines)).toEqual([`${RETRY} at ${at}: uncertain`])
})

it('reads code in a here-document of a script, and not its comments outside it', () => {
  const lines = [
    ' cat <<EOF',
    '+setTimeout(stop, 5000)',
    ' $END',
    ' EOF',
    '+# setTimeout(stop, 5000)',
  ]
  expect(found(SCRIPT, lines)).toEqual([`${TIMEOUT} at 2: uncertain`])
})

it('asks about a Rust attribute in a here-document that opens above the hunk', () => {
  const lines = ['+# retries=3', '+#[ignore]', ' EOF']
  expect(found(SCRIPT, lines)).toEqual([`${SKIP} at 2: uncertain`])
})

it('asks about a comment in a script that the grammar cannot read all of', () => {
  expect(found(SCRIPT, [' it\'s "', '+a # --retries=3'])).toEqual([`${RETRY} at 2: uncertain`])
})

it('pairs a command with the one it replaces when a comment is added after it', () => {
  const lines = ['-jest --testTimeout=9000', '+jest --testTimeout=5000 # enough']
  expect(found(SCRIPT, lines)).toEqual([])
})

it('escalates a raised timeout that the check can compare only when the file decides merges', () => {
  const lines = ['-timeout = 30', '+timeout = 60']
  expect(found(TOML, lines)).toEqual([`${TIMEOUT} at 1: uncertain`])
  expect(found('.claude/classifiers/test/a.toml', lines)).toEqual([`${TIMEOUT} at 1: escalate`])
})
