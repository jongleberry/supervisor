import { describe, expect, it } from 'vitest'
import { hitInputText, hitKey, isHitKey, scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const TEST = 'test/a.test.ts'
const CONFIG = 'vitest.config.ts'
const PY = 'test_a.py'
const scan = (path: string, lines: string[]) => scanDiff(diffOf({ path, lines }), ['tradeoff'])
const answers = (path: string, lines: string[]) =>
  scan(path, lines).map(({ rule, answer }) => `${rule}: ${answer}`)

/** Both ends of the call are outside the hunk, so the parser reports the lines as an error. */
const cut = (...lines: string[]) => ['   },', '   test: {', ...lines, '     include: [']

describe('run settings on a line no parser read', () => {
  it.each([
    ['adds a retry', CONFIG, cut('+    retry: 3,')],
    ['adds a retry', CONFIG, cut('-    retry: 1,', '+    retry: 3,')],
    ['serialises a suite', CONFIG, cut('+    workers: 1,')],
    ['excludes tests', CONFIG, cut("+    exclude: ['a'],")],
    ['adds a skip', TEST, ["+describe.skip('x', () => {", "   it('a', () => {", '     expect(f({']],
    [
      'adds a skip',
      TEST,
      [' * see', "+ * Use it.skip('x') for slow rows.", ' */', " it('b', () => {})"],
    ],
    ['adds a skip', 'test_a.py', ['+@pytest.mark.skip']],
    ['excludes tests', CONFIG, cut("+    script: 'vitest --exclude a',")],
  ])('asks whether it %s in %s: %j', (rule, path, lines) => {
    expect(answers(path, lines)).toEqual([`${rule}: uncertain`])
  })

  it.each([
    ['a readable new retry', CONFIG, ['+  retry: 3,'], 'adds a retry'],
    ['a readable raised retry', CONFIG, ['-  retry: 1,', '+  retry: 3,'], 'adds a retry'],
    ['a readable skip', TEST, ["+it.skip('x', () => {})"], 'adds a skip'],
    [
      'a line too long to show whole',
      CONFIG,
      cut(`+    workers: 1, name: '${'a'.repeat(200)}',`),
      'serialises a suite',
    ],
  ])('escalates %s', (_name, path, lines, rule) => {
    expect(answers(path, lines)).toEqual([`${rule}: escalate`])
  })

  it.each([
    ['adds a retry', cut('+    retry: 3,')],
    ['serialises a suite', cut('+    workers: 1,')],
  ])('never asks about a policy file that %s', (rule, lines) => {
    const path = '.claude/classifiers/test/a.test.ts'
    expect(answers(path, lines)).toEqual([`${rule}: escalate`])
  })

  it('does not ask about a call with no number', () => {
    expect(answers(PY, ['+  with_timeout(limit) ! `'])).toEqual([])
  })

  it('does not hit on an unread retry that went down', () => {
    expect(answers(CONFIG, cut('-    retry: 3,', '+    retry: 1,'))).toEqual([])
  })

  it('gives two settings on one line two keys, each naming what is suspected', () => {
    const hits = scan(CONFIG, cut("+    workers: 1, exclude: ['a'],"))
    const keys = hits.map(hitKey)
    expect(new Set(keys).size).toBe(2)
    expect(keys.every(isHitKey)).toBe(true)
    expect(keys[0]).toMatch(/^supervisor\/run-setting-hit#[0-9a-f]{12}$/)
    expect(hits.map((hit) => hitInputText(hit).split('\n')[2])).toEqual([
      'suspected: serialises a suite',
      'suspected: excludes tests',
    ])
  })

  it('never shows the classifier a count that another line kept', () => {
    const kept = '+    retry:  100,'
    const [raised] = scan(CONFIG, cut('-    retry: 100,', '-    retry: 1,', kept, '+    retry: 2,'))
    expect(hitInputText(raised!)).toContain('-    retry: 1,\n+    retry: 2,')
    const [added] = scan(CONFIG, cut('-    retry: 100,', kept, '+    retry: 2,'))
    expect(added).toMatchObject({ line: 4, answer: 'escalate' })
  })

  it('asks about a kept count that gained a comment', () => {
    const lines = [
      '-  retries: 100,',
      '-  retries: 1,',
      '+  retries: 100, // kept',
      '+  retries: 2,',
    ]
    expect(scan(CONFIG, cut(...lines))).toMatchObject([{ line: 3, answer: 'uncertain' }])
  })

  it.each([
    ["run: 'pw test --retries=1',", "run: 'pw test --retries=4', // same as before"],
    ['testTimeout: 10,', 'testTimeout: 45, // slow, see notes'],
    ['retries: 1,', 'retries: 4, // slow; see notes'],
    ['limit: withTimeout(fn, 60),', 'limit: withTimeout(fn, 90), // slow'],
  ])('shows the line replaced when a comment was added: %s -> %s', (before, after) => {
    const hits = scan(CONFIG, cut(`-  ${before}`, `+  ${after}`))
    expect(hits).toMatchObject([{ answer: 'uncertain' }])
    expect(hitInputText(hits[0]!)).toContain(`-  ${before}\n+  ${after}`)
  })

  it.each([
    ['two lines it could replace', ['-  retries: 9,', '-  retries: 1,', '+  retries: 4, // slow']],
    [
      'two lines that could replace one',
      ['-  retries: 1,', '+  retries: 1, // a', '+  retries: 4, // b'],
    ],
    ['a line in another place', ['-  retries: 1,', '   name,', '+  retries: 4, // slow']],
    ['a line another count kept', ['-  retries: 9,', '+  retries: 9,', '+  retries: 4,']],
  ])('escalates a retry with %s', (_name, lines) => {
    expect(new Set(scan(CONFIG, cut(...lines)).map(({ answer }) => answer))).toEqual(
      new Set(['escalate']),
    )
  })

  /** A timeout in Python that the grammar makes no token of, so that its text is matched. */
  const limit = (ms: number, note = '') => `  run: vitest --test-timeout=${ms} ! \`${note}`
  it.each([
    [
      'two lines it could replace',
      [`-${limit(1000)}`, `-${limit(9000)}`, `+${limit(4000, ' # a')}`],
    ],
    [
      'two lines that could replace one',
      [`-${limit(1000)}`, `+${limit(900, ' # a')}`, `+${limit(4000, ' # b')}`],
    ],
    ['a line in another place', [`-${limit(1000)}`, '   x = 1', `+${limit(4000, ' # a')}`]],
    [
      'settings from two lines',
      [`-${limit(1000)}`, '-  run: vitest --timeout=1000 ! `', `+${limit(900)} --timeout=4000`],
    ],
  ])('escalates a timeout with %s', (_name, lines) => {
    expect(new Set(scan(PY, lines).map(({ answer }) => answer))).toEqual(new Set(['escalate']))
  })

  it.each([
    ['too long to show whole', `-${limit(1000)} ${'a'.repeat(200)}`],
    ['holding a secret', `-${limit(1000)} TOKEN=ghp_${'a'.repeat(36)}`],
  ])('escalates a timeout whose replaced line is %s', (_name, before) => {
    expect(scan(PY, [before, `+${limit(4000, ' # a')}`])).toMatchObject([{ answer: 'escalate' }])
  })

  it('shows the line replaced when a comment was added to an unread timeout', () => {
    const [hit] = scan(PY, [`-${limit(1000)}`, `+${limit(4000, ' # slow')}`])
    expect(hit).toMatchObject({ answer: 'uncertain' })
    expect(hitInputText(hit!)).toContain(`-${limit(1000)}\n+${limit(4000, ' # slow')}`)
  })

  it('shows the line replaced when the first setting on the new line is new', () => {
    const after = '  run: vitest --hook-timeout=100 --test-timeout=4000 ! `'
    const [hit] = scan(PY, [`-${limit(1000)}`, `+${after}`])
    expect(hit).toMatchObject({ answer: 'uncertain' })
    expect(hitInputText(hit!)).toContain(`-${limit(1000)}\n+${after}`)
  })

  it('asks about a call with a number and a timeout turned off on an unread line', () => {
    expect(answers(PY, ['+  with_timeout(fn, 60) ! `'])).toEqual(['raises a timeout: uncertain'])
    expect(answers(PY, [`-${limit(60)}`, `+${limit(0)}`])).toEqual(['raises a timeout: uncertain'])
    expect(answers(PY, [`-${limit(0)}`, `+${limit(60)}`])).toEqual([])
  })

  it('ignores a comment added after an unchanged retry in a string', () => {
    const run = "run('vitest --retry 3')"
    expect(answers(TEST, [`-${run}`, `+${run} // kept`])).toEqual([])
  })

  it('shows the classifier the retry count a line replaced', () => {
    const [hit] = scan(CONFIG, cut('-    retry: 1,', '+    retry: 3,'))
    expect(hitInputText(hit!)).toContain('-    retry: 1,\n+    retry: 3,')
  })
})
