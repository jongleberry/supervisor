import { describe, expect, it } from 'vitest'
import { hitKey, scanDiff, uncertainOf, type Hit } from '../src/diffcheck/index.js'
import { QUESTIONS, questionOf } from '../src/diffcheck/questions.js'
import { classifierPatch } from '../src/diffcheck/types.js'
import { summarizeHit } from '../src/policy/hit-classifier.js'
import { diffOf } from './helpers/diff.js'

type Files = Parameters<typeof diffOf>

const hitsOf = (...files: Files): Hit[] => scanDiff(diffOf(...files), ['tradeoff'])
const asked = (...files: Files) => hitsOf(...files).map((hit) => hit.question)
const shownTo = (question: string, ...files: Files) =>
  hitsOf(...files).find((hit) => hit.question === question)![classifierPatch]!

const RUNS = ['test-retries', 'test-skips', 'test-serial', 'test-timeouts']
const SETTINGS = ['test-retries', 'test-skips', 'test-exclusions', 'test-serial', 'test-timeouts']

describe('which questions a diff raises', () => {
  it.each(['vitest.config.ts', 'package.json', 'pyproject.toml', 'pytest.ini', '.mocharc.json'])(
    'asks every setting question about %s',
    (path) => {
      expect(asked({ path, lines: ['+x = 1'] })).toEqual(SETTINGS)
    },
  )

  it.each(['tests/conftest.py', 'test/run.sh'])(
    'asks about exclusions in %s, which selects tests',
    (path) => {
      expect(asked({ path, lines: ['+x = 1'] })).toEqual(SETTINGS)
    },
  )

  it.each(['src/a.test.ts', 'tests/test_a.py', 'store/store_test.go', 'tests/a.rs', 'e2e/a.ts'])(
    'asks about a line added to the test %s',
    (path) => {
      expect(asked({ path, lines: ['+x = 1'] })).toEqual(RUNS)
    },
  )

  it.each([
    'src/a.ts',
    'README.md',
    'test/README.md',
    'test/fixtures/vitest.config.ts',
    'testdata/run.yaml',
    'vitest.config.md',
    'pnpm-lock.yaml',
  ])('asks nothing about %s', (path) => {
    expect(asked({ path, lines: ['-x = 2', '+x = 1'] })).toEqual([])
  })

  it('asks about removals when a test loses a line, is deleted or is renamed', () => {
    const path = 'test/a.test.ts'
    expect(asked({ path, lines: ['-x = 1'] })).toEqual([...RUNS, 'test-removals'])
    expect(asked({ path, status: 'deleted', lines: ['-x = 1'] })).toEqual(['test-removals'])
    expect(asked({ path: 'docs/a.md', from: path, status: 'renamed' })).toEqual(['test-removals'])
  })

  it.each([
    'src/__snapshots__/cart.test.tsx.snap',
    'test/__snapshots__/cart.ambr',
    'crates/x/src/snapshots/cart.snap',
    'web/cart.spec.ts-snapshots/cart.txt',
  ])('asks about a change to the snapshot %s', (path) => {
    expect(asked({ path, lines: ['-x = 2', '+x = 1'] })).toEqual(['test-snapshots'])
    expect(asked({ path, status: 'deleted', lines: ['-x = 1'] })).toEqual(['test-snapshots'])
    expect(asked({ path: 'docs/a.md', from: path, status: 'renamed' })).toEqual(['test-snapshots'])
    expect(asked({ path, status: 'added', lines: ['+x = 1'] })).toEqual([])
  })

  it('asks about a changed image that a test compares with', () => {
    const path = 'web/cart.spec.ts-snapshots/cart.png'
    expect(asked({ path, binary: true })).toEqual(['test-snapshots'])
  })

  it('asks nothing about a dependency version that package.json bumps', () => {
    const lines = [' "dependencies": {', '-    "yaml": "^2.9.0",', '+    "yaml": "^2.9.1",', ' }']
    expect(asked({ path: 'package.json', lines })).toEqual([])
  })
})

describe('what a question is shown', () => {
  const test = { path: 'test/a.test.ts', lines: ['-old()', '+next()'] }
  const config = { path: 'vitest.config.ts', lines: ['+  retry: 2,'] }
  const source = { path: 'src/a.ts', lines: ['+code()'] }
  const lock = { path: 'pnpm-lock.yaml', lines: ['+lock: 1'] }
  const all = [source, test, config, lock] as const

  it('shows each question only the files it is about', () => {
    expect(shownTo('test-retries', ...all)).toBe(diffOf(test, config))
    expect(shownTo('test-exclusions', ...all)).toBe(diffOf(config))
    expect(shownTo('test-removals', ...all)).toBe(diffOf(source, test, config))
  })

  it('shows the cause of a changed snapshot', () => {
    const snapshot = { path: 'src/__snapshots__/a.test.ts.snap', lines: ['-old', '+next'] }
    expect(shownTo('test-snapshots', source, snapshot, lock)).toBe(diffOf(source, snapshot))
  })

  it('names the first file and counts the rest', () => {
    const [retries, , exclusions] = hitsOf(...all)
    expect(retries).toMatchObject({ file: test.path, text: 'and 1 more changed files' })
    expect(exclusions).toMatchObject({ file: config.path })
    expect(exclusions).not.toHaveProperty('text')
    expect(summarizeHit(retries!)).toEqual({
      key: hitKey(retries!),
      rule: 'may retry tests',
      file: test.path,
      text: 'and 1 more changed files',
    })
  })

  it('sends a change that is too long to a person, and says so once', () => {
    const lines = Array<string>(120).fill('+' + 'a'.repeat(999))
    const hits = hitsOf({ path: 'test/a.test.ts', lines })
    expect(hits).toEqual([
      {
        check: 'tradeoff',
        rule: 'test change no classifier can read',
        file: 'test/a.test.ts',
        answer: 'escalate',
        text: expect.stringMatching(/^its diff is 12\d{4} characters long$/),
      },
    ])
    expect(uncertainOf(hits)).toEqual([])
  })
})

describe('the key of an answer', () => {
  const keysOf = (line: string) => hitsOf({ path: 'test/a.test.ts', lines: [line] }).map(hitKey)

  it('names the question and changes with what it is shown', () => {
    const keys = keysOf('+a()')
    expect(keys.map((key) => key.replace(/#[0-9a-f]{12}$/, ''))).toEqual(
      RUNS.map((name) => `supervisor/${name}`),
    )
    expect(keysOf('+a()')).toEqual(keys)
    expect(keysOf('+b()').some((key) => keys.includes(key))).toBe(false)
  })

  it('leads back to the question, and no other key does', () => {
    for (const question of QUESTIONS) {
      expect(questionOf(`supervisor/${question.name}#0123456789ab`)).toBe(question)
    }
    expect(questionOf('repo/classify')).toBeUndefined()
    expect(questionOf('supervisor/test-retries')).toBeUndefined()
  })
})
