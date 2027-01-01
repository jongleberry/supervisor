import { describe, expect, it } from 'vitest'
import { hitInputText, hitKey, isHitKey, scanDiff } from '../src/diffcheck/index.js'
import { parseDiff, sectionsOf } from '../src/diffcheck/parse.js'
import { diffOf } from './helpers/diff.js'

const SCRIPT = 'tests/run.sh'
const scan = (...files: Parameters<typeof diffOf>) => scanDiff(diffOf(...files), ['tradeoff'])
const found = (path: string, lines: string[]) =>
  scan({ path, lines }).map(({ rule, answer }) => `${rule}: ${answer}`)
const ASKED = ['may change how tests run: uncertain']
const ESCALATED = ['may change how tests run: escalate']

describe('a file no grammar reads', () => {
  it.each([
    SCRIPT,
    '.github/actions/test/run',
    '.github/workflows/ci.yml',
    '.gitlab-ci.yml',
    'pytest.ini',
    'setup.cfg',
    'tests/ATest.kt',
  ])('is asked about once, whatever its lines say: %s', (path) => {
    expect(found(path, [' a', '+retries: 3', '+b', '-c', '+timeout: 60'])).toEqual(ASKED)
    expect(found(path, ['+plain words'])).toEqual(ASKED)
  })

  it('shows the classifier the whole diff of that file and no other', () => {
    const lines = ['-pytest', '+pytest --reruns 3']
    const other = { path: 'tests/other.sh', lines: ['+echo other'] }
    const hits = scan({ path: 'src/a.ts', lines: ['+a()'] }, { path: SCRIPT, lines }, other)
    expect(hits).toHaveLength(2)
    expect(hits[0]!.line).toBeUndefined()
    expect(hitInputText(hits[0]!)).toBe(diffOf({ path: SCRIPT, lines }))
  })

  it('has a key that changes with any line of the diff', () => {
    const keys = [['+a'], ['+b'], [' x', '+a']].map((lines) =>
      hitKey(scan({ path: SCRIPT, lines })[0]!),
    )
    expect(new Set(keys).size).toBe(3)
    expect(keys.every(isHitKey)).toBe(true)
    expect(keys[0]).toMatch(/^supervisor\/settings-file-hit#[0-9a-f]{12}$/)
  })

  it.each([
    ['outside tests and CI', 'scripts/run.sh', ['+pytest --reruns 3']],
    ['that gained no line', SCRIPT, [' a', '-pytest --reruns 3']],
    [
      'that only moves a pinned action',
      '.github/workflows/ci.yml',
      [
        `-      - uses: actions/checkout@${'a'.repeat(40)} # v4`,
        `+      - uses: actions/checkout@${'b'.repeat(40)} # v5`,
      ],
    ],
  ])('is not asked about when it is one %s', (_name, path, lines) => {
    expect(found(path, lines)).toEqual([])
  })

  it.each([
    ['holds a secret on a changed line', SCRIPT, [`+TOKEN=ghp_${'a'.repeat(36)}`]],
    ['is too long to show', SCRIPT, Array.from({ length: 2_000 }, () => `+${'a b '.repeat(20)}`)],
    ['decides what merges', '.claude/classifiers/test/run.sh', ['+a']],
  ])('escalates when its diff %s', (_name, path, lines) => {
    expect(found(path, lines)).toEqual(ESCALATED)
  })

  it('is still asked about when only an unchanged line holds a secret', () => {
    const secret = `ghp_${'a'.repeat(36)}`
    const [hit] = scan({ path: SCRIPT, lines: [` TOKEN=${secret}`, '+pytest'] })
    expect(hit!.answer).toBe('uncertain')
    expect(hitInputText(hit!)).not.toContain(secret)
  })

  it('goes to a person once when a line is too long to scan', () => {
    expect(found(SCRIPT, [`+${'a'.repeat(10_001)}`, '+b'])).toEqual(['unreadable line: escalate'])
  })
})

describe('sectionsOf', () => {
  it('gives one section per file, in the order of the files', () => {
    const files = [
      { path: 'a.sh', lines: ['+diff --git a/x b/x', '-b'] },
      { path: 'b.ts', from: 'c.ts', status: 'renamed' as const },
      { path: 'd.yml', lines: ['+e'] },
    ]
    const diff = `a commit message\n${diffOf(...files)}`
    expect(sectionsOf(diff)).toEqual(files.map((file) => diffOf(file)))
    expect(parseDiff(diff).map(({ path }) => path)).toEqual(['a.sh', 'b.ts', 'd.yml'])
  })
})
