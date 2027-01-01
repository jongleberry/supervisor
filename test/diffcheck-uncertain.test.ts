import { describe, expect, it } from 'vitest'
import {
  formatAnswered,
  hitBlockers,
  hitInputText,
  hitKey,
  scanDiff,
  uncertainOf,
} from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const TOML = 'pyproject.toml'
const hitsOf = (path: string, lines: string[], start = 10) =>
  scanDiff(diffOf({ path, lines, start }), ['tradeoff'])

describe('a hit answers escalate or uncertain', () => {
  it('asks about a new timeout with a readable value and nothing to compare', () => {
    const hits = hitsOf(TOML, ["+      SEGMENT_DOWNLOAD_TIMEOUT_MINS = '1'"])
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ rule: 'raises a timeout', answer: 'uncertain', line: 10 })
    expect(uncertainOf(hits)).toEqual(hits)
  })

  it.each([
    ['a raise from a readable earlier value', ['-  testTimeout: 10,', '+  testTimeout: 360,']],
    ['an unreadable value', ['+  testTimeout: LIMIT,']],
    ['an added slow test', ['+test.slow()']],
    ['an added retry', ['+  retries: 3,']],
    ['an added skip', ["+it.skip('x', () => {})"]],
  ])('escalates %s', (_name, lines) => {
    const path = lines.some((line) => line.includes('slow') || line.includes('skip'))
      ? 'test/a.test.ts'
      : 'vitest.config.ts'
    const hits = hitsOf(path, lines)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((hit) => hit.answer === 'escalate')).toBe(true)
    expect(hits.every((hit) => hit.context === undefined)).toBe(true)
  })

  it('escalates a long line, a removed test and an always-human path', () => {
    const long = hitsOf(TOML, [`+  timeout-minutes = ${'1'.repeat(10_001)}`])
    expect(long.map((hit) => [hit.rule, hit.answer])).toEqual([['unreadable line', 'escalate']])
    const removed = scanDiff(diffOf({ path: 'test/a.test.ts', status: 'deleted' }))
    expect(removed.every((hit) => hit.answer === 'escalate')).toBe(true)
    const human = scanDiff(diffOf({ path: 'db/migrations/1.sql', lines: ['+DROP TABLE t'] }))
    expect(human.length).toBeGreaterThan(0)
    expect(human.every((hit) => hit.answer === 'escalate')).toBe(true)
  })

  it('never asks about a timeout in a policy file', () => {
    const hits = hitsOf('.claude/classifiers/x/package.json', ['+  "timeout": 600000,'])
    expect(hits.map((hit) => hit.answer)).toEqual(['escalate'])
  })

  it('gives the classifier the hit line and nearby lines as written, comments included', () => {
    const lines = [
      ' [jobs]',
      '   test = 1',
      '+    # lowered from 360 minutes',
      '+    timeout-minutes = 360 # this lowers it',
      '     steps = 2',
    ]
    const [found] = hitsOf(TOML, lines)
    expect(found!.answer).toBe('uncertain')
    expect(found!.context).toEqual([
      ' [jobs]',
      '   test = 1',
      '     # lowered from 360 minutes',
      '+    timeout-minutes = 360 # this lowers it',
      '     steps = 2',
    ])
    expect(hitInputText(found!)).toBe(
      `file: ${TOML}\nline: 13\n [jobs]\n   test = 1\n     # lowered from 360 minutes\n+    timeout-minutes = 360 # this lowers it\n     steps = 2`,
    )
  })

  it('masks a secret on a nearby line', () => {
    const secret = 'ghp_' + 'a'.repeat(36)
    const [found] = hitsOf(TOML, [`+  token = '${secret}'`, '+  timeout-minutes = 60'])
    expect(found!.context!.join('\n')).not.toContain(secret)
    expect(found!.context!.join('\n')).toContain('[redacted]')
  })

  it('keys a hit by its file, line and text', () => {
    const one = hitsOf(TOML, ["+  SEGMENT_DOWNLOAD_TIMEOUT_MINS = '1'"])[0]!
    const same = hitsOf(TOML, ["+  SEGMENT_DOWNLOAD_TIMEOUT_MINS = '1'"])[0]!
    const moved = hitsOf(TOML, ["+  SEGMENT_DOWNLOAD_TIMEOUT_MINS = '1'"], 20)[0]!
    const other = hitsOf(TOML, ["+  SEGMENT_DOWNLOAD_TIMEOUT_MINS = '2'"])[0]!
    expect(hitKey(one)).toMatch(/^supervisor\/timeout-hit#[0-9a-f]{12}$/)
    expect(hitKey(same)).toBe(hitKey(one))
    expect(new Set([one, moved, other].map(hitKey)).size).toBe(3)
  })

  it('makes only escalating hits blockers, and counts the extra ones', () => {
    const lines = ['+  testTimeout: 1,', '+  retry: 2,']
    const hits = hitsOf('vitest.config.ts', lines)
    expect(hits.map((hit) => hit.answer)).toEqual(['escalate', 'uncertain'])
    expect(hitBlockers(hits)).toEqual([
      'flake-fix trade-off: adds a retry: vitest.config.ts:11: +retry: 2,',
    ])
    expect(hitBlockers(hits.slice(1))).toEqual([])
    const many = hitsOf(
      'vitest.config.ts',
      Array.from({ length: 12 }, (_, i) => `+  retry: ${i + 1},`),
    )
    expect(hitBlockers(many)).toHaveLength(11)
    expect(hitBlockers(many).at(-1)).toBe('and 2 more diff hits')
    expect(formatAnswered(hits[1]!)).toMatch(/\[uncertain\]$/)
  })
})

describe('a line is uncertain only when every unproved entry on it is', () => {
  const CONFIG = 'vitest.config.ts'
  it.each([
    ['a slow test after a new timeout', 'test/a.test.ts', ['+test.setTimeout(1000); test.slow()']],
    ['a slow test before a new timeout', 'test/a.test.ts', ['+test.slow(); test.setTimeout(1000)']],
    [
      'an unreadable value after a new timeout',
      CONFIG,
      ['+  { timeout: 1000, hookTimeout: LIMIT }'],
    ],
    [
      'an unreadable value before a new timeout',
      CONFIG,
      ['+  { hookTimeout: LIMIT, timeout: 1000 }'],
    ],
    [
      'a raised value after a new timeout',
      CONFIG,
      ['-  { timeout: 1000, hookTimeout: 1000 }', '+  { timeout: 1000, hookTimeout: 5000 }'],
    ],
    [
      'a raised value before a new timeout',
      CONFIG,
      ['-  { hookTimeout: 1000, timeout: 1000 }', '+  { hookTimeout: 5000, timeout: 1000 }'],
    ],
    ['a new timeout of 0', CONFIG, ['+  testTimeout: 0,']],
    ['a new 0 after a new timeout', CONFIG, ['+  { hookTimeout: 2000, timeout: 0 }']],
    ['a new 0 before a new timeout', CONFIG, ['+  { timeout: 0, hookTimeout: 2000 }']],
  ])('escalates %s', (_name, path, lines) => {
    const hits = hitsOf(path, lines)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((hit) => hit.answer === 'escalate' && hit.context === undefined)).toBe(true)
  })

  it('stays uncertain when every entry on the line is new and readable', () => {
    const hits = hitsOf(CONFIG, ['+  { timeout: 1000, hookTimeout: 2000 }'])
    expect(hits.map((hit) => hit.answer)).toEqual(['uncertain'])
  })
})

describe('the classifier must see the whole hit line', () => {
  const CONFIG = 'vitest.config.ts'
  const secret = 'ghp_' + 'a'.repeat(36)

  it('escalates a new timeout on a line longer than the cut', () => {
    const hits = hitsOf(CONFIG, [`+  { name: '${'x'.repeat(250)}', testTimeout: 600000 }`])
    expect(hits.map((hit) => [hit.rule, hit.answer])).toEqual([['raises a timeout', 'escalate']])
    expect(hits[0]!.context).toBeUndefined()
  })

  it('escalates a new timeout on a line with a masked secret', () => {
    const hits = hitsOf(CONFIG, [`+  { token: '${secret}', testTimeout: 600000 }`])
    expect(hits.map((hit) => hit.answer)).toEqual(['escalate'])
    expect(hits[0]!.text).toContain('[redacted]')
  })

  it('keeps an ordinary short line, and a trailing comment, uncertain', () => {
    expect(hitsOf(CONFIG, ['+  testTimeout: 600000,']).map((hit) => hit.answer)).toEqual([
      'uncertain',
    ])
    const commented = hitsOf(CONFIG, ['+  testTimeout: 600000, // slow'])
    expect(commented.map((hit) => hit.answer)).toEqual(['uncertain'])
    expect(hitInputText(commented[0]!)).toContain('+  testTimeout: 600000, // slow')
  })

  it.each(['//', '#'])('keeps a %s inside a string from hiding the timeout', (mark) => {
    const [found] = hitsOf(CONFIG, [`+  { testTimeout: 600000, name: 'a ${mark} b' }`])
    expect(found!.answer).toBe('uncertain')
    expect(hitInputText(found!)).toContain(`{ testTimeout: 600000, name: 'a ${mark} b' }`)
  })
})
