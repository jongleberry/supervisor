import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const TEST = 'test/a.test.ts'
const VIEW = 'test/a.test.tsx'
const YAML = 'test/run.yml'
const found = (path: string, lines: string[]) =>
  scanDiff(diffOf({ path, lines }), ['tradeoff']).map(({ rule, answer }) => `${rule}: ${answer}`)

describe('settings in the strings of source code', () => {
  it.each([
    ["run('PLAYWRIGHT_TIMEOUT=5000 npx pw')", "run('PLAYWRIGHT_TIMEOUT=60000 npx pw')"],
    ['const ci = `timeout-minutes: 5`', 'const ci = `timeout-minutes: 50`'],
    ["run('A_TIMEOUT=5 pw', 'timeout: 9')", "run('A_TIMEOUT=6 pw', 'timeout: 9')"],
  ])('asks about a raise outside a flag: %s', (before, after) => {
    expect(found(TEST, [`-  ${before}`, `+  ${after}`])).toEqual(['raises a timeout: uncertain'])
    expect(found(TEST, [`-  ${after}`, `+  ${before}`])).toEqual([])
  })

  it('reports a retry variable of a command', () => {
    expect(found(TEST, ["+  run('CI=1 RETRIES=5 npx pw')"])).toEqual(['adds a retry: escalate'])
    expect(found(TEST, ["+  run('RETRIES=0 npx pw')"])).toEqual([])
    const lowered = ["-  run('RETRIES=5 npx pw')", "+  run('RETRIES=2 npx pw')"]
    expect(found(TEST, lowered)).toEqual([])
  })

  it.each([["fetch('/jobs?retry=1')"], ["expect(error).toBe('timeout reached')"]])(
    'does not hit on %s',
    (code) => {
      expect(found(TEST, [`+  ${code}`])).toEqual([])
    },
  )
})

describe('settings in JSX attributes', () => {
  it.each([
    ['timeout={1000}', 'timeout={60000}'],
    ['timeout="1000"', 'timeout="60000"'],
    ['retry={1}', 'retry={5}'],
  ])('reports a raise from %s to %s', (before, after) => {
    const rule = before.startsWith('retry') ? 'adds a retry' : 'raises a timeout'
    const view = (attribute: string) => `  render(<Poller ${attribute} />)`
    expect(found(VIEW, [`-${view(before)}`, `+${view(after)}`])).toEqual([`${rule}: escalate`])
    expect(found(VIEW, [`-${view(after)}`, `+${view(before)}`])).toEqual([])
  })

  it('has no value for a bare attribute or an empty one', () => {
    expect(found(VIEW, ['+  render(<Poller retry />)'])).toEqual([])
    expect(found(VIEW, ['+  render(<Poller retry={/* none */} />)'])).toEqual([])
  })
})

describe('a number inside an argument of a timeout call', () => {
  it.each([
    ['withTimeout(fn, seconds(60))', 'withTimeout(fn, seconds(600))'],
    ['withTimeout(fn, 60 * SECOND)', 'withTimeout(fn, 600 * SECOND)'],
    ['withTimeout(fn, { ms: 60 })', 'withTimeout(fn, { ms: 600 })'],
  ])('is asked about: %s', (before, after) => {
    expect(found(TEST, [`-  await ${before}`, `+  await ${after}`])).toEqual([
      'raises a timeout: uncertain',
    ])
  })

  it('is not a number in the callback', () => {
    expect(found(TEST, ['+  await withTimeout(() => load(3), limit)'])).toEqual([])
  })
})

describe('trailing comments in text files', () => {
  it.each([
    ['retry: false # disabled'],
    ["retry: false # don't retry"],
    ['run: npm test # retries: 3'],
    ['run: npm test # timeout 30 minutes'],
    [`run: 'a "b"' # --retries=3`],
    ['run: vitest # was "retry: 3"'],
    [`run: vitest # don't set 'retry: 3'`],
    ['name: "a" # use "--timeout 900"'],
    [`run: echo a'b' # --retries=3`],
  ])('does not read a setting from the comment of %s', (line) => {
    expect(found(YAML, [`+  ${line}`])).toEqual([])
  })

  it.each([
    ['run: "echo # && pw --retries=3"'],
    ["run: 'echo # && pw --retries=3'"],
    [String.raw`run: "echo \" # && pw --retries=3"`],
    ["run: echo don't # --retries=3"],
    ["run: echo it's a 'b # c' --retries=3"],
    ["run: echo 'it's # ' --retries=3"],
    [String.raw`run: echo \"a # b\" --retries=3`],
  ])('reads a setting after a mark that is or may be in quotes: %s', (line) => {
    expect(found(YAML, [`+  ${line}`])).toEqual(['adds a retry: escalate'])
  })
})
