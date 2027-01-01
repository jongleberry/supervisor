import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { validateConfigData } from '../src/cli/config-validate.js'
import {
  EXEMPTABLE_RULES,
  globToRegExp,
  pathMatches,
  splitExcluded,
} from '../src/diffcheck/exclusions.js'
import { CONTENT_RULES } from '../src/diffcheck/human-rules.js'
import { scanDiffDetailed, type Hit } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const LOCK = 'lock or isolation level'
const FIXTURE = 'crates/no-mistakes/fixtures/postgres-transaction-callbacks/helper-late-scalar.ts'
const TESTS_DIR =
  'crates/no-mistakes-postgres-engine/src/embedded/transaction_callback_tests/helper_regressions.rs'
const GLOBS = ['legacy/**', 'fixtures/**', 'test-cases/**', '**/tests/**', '*_tests.rs']
const SCOPE = {
  repository: 'jongleberry/no-mistakes',
  exclusions: [{ repo: 'JongLeberry/No-Mistakes', rule: LOCK, paths: [...GLOBS, '**/*_tests/**'] }],
}

const hit = (file: string, rule = LOCK, line: number | null = 3): Hit => ({
  check: 'always-human',
  rule,
  file,
  answer: 'escalate',
  ...(line === null ? {} : { line }),
})

describe('exclusion globs', () => {
  it.each([
    [FIXTURE, 'fixtures/**', true],
    ['fixtures/a.ts', 'fixtures/**', true],
    ['src/fixtures.ts', 'fixtures/**', false],
    ['/crates/x/fixtures/a.ts', '/fixtures/**', false],
    ['fixtures/a.ts', '/fixtures/**', true],
    ['crates/x/test-cases/a/b.rs', 'test-cases/**', true],
    ['tests/a.rs', '**/tests/**', true],
    ['crates/x/tests/deep/a.rs', '**/tests/**', true],
    ['crates/x/mytests/a.rs', '**/tests/**', false],
    [TESTS_DIR, '**/tests/**', false],
    [TESTS_DIR, '**/*_tests/**', true],
    ['crates/x/src/parser_tests.rs', '*_tests.rs', true],
    ['parser_tests.rs', '*_tests.rs', true],
    ['crates/x/src/parser_tests.rs.bak', '*_tests.rs', false],
    ['a/b/c.snap', '**/*.snap', true],
    ['a/b.c', 'a/?.c', true],
    ['a/bb.c', 'a/?.c', false],
    ['a/b/c.ts', 'a/*.ts', false],
    ['x/a+b(1).ts', 'a+b(1).ts', true],
  ])('%s against %s is %s', (path, glob, expected) => {
    expect(pathMatches(path, glob)).toBe(expected)
  })

  it('does not let a single star cross a directory', () => {
    expect(globToRegExp('a/*.ts').test('a/b/c.ts')).toBe(false)
    expect(globToRegExp('a/**').test('a/b/c.ts')).toBe(true)
  })
})

describe('splitExcluded', () => {
  it('drops a named content rule on a matching path, in the named repository only', () => {
    const hits = [hit(FIXTURE), hit(TESTS_DIR), hit('src/db.ts')]
    expect(splitExcluded(hits, 'jongleberry/no-mistakes', SCOPE.exclusions)).toEqual({
      hits: [hits[2]],
      excluded: [hits[0], hits[1]],
    })
    expect(splitExcluded(hits, 'jongleberry/other', SCOPE.exclusions).hits).toEqual(hits)
  })

  it('keeps other rules, path hits, and non-exemptable rules even when listed', () => {
    const exclusions = [
      { repo: 'o/r', rule: LOCK, paths: ['**'] },
      { repo: 'o/r', rule: 'secret token', paths: ['**'] },
      { repo: 'o/r', rule: 'migration', paths: ['**'] },
    ]
    const hits = [
      hit('a.ts', 'irreversible delete'),
      hit('a.ts', LOCK, null),
      hit('a.ts', 'secret token'),
      hit('db/migrations/1.sql', 'migration'),
      hit('a.ts', 'workflow permissions'),
    ]
    expect(splitExcluded(hits, 'o/r', exclusions)).toEqual({ hits, excluded: [] })
  })

  it('drops a renamed hit only when every path is covered, by one entry or several', () => {
    const moved: Hit = { ...hit('test-cases/a.ts'), oldFile: 'fixtures/a.ts' }
    const fixtures = { repo: 'o/r', rule: LOCK, paths: ['fixtures/**'] }
    const testCases = { repo: 'o/r', rule: LOCK, paths: ['test-cases/**'] }
    expect(splitExcluded([moved], 'o/r', [fixtures, testCases]).excluded).toEqual([moved])
    expect(splitExcluded([moved], 'o/r', [testCases])).toEqual({ hits: [moved], excluded: [] })
  })

  it('does not drop a tradeoff hit', () => {
    const tradeoff: Hit = { ...hit('tests/a.ts'), check: 'tradeoff' }
    expect(splitExcluded([tradeoff], 'o/r', [{ repo: 'o/r', rule: LOCK, paths: ['**'] }])).toEqual({
      hits: [tradeoff],
      excluded: [],
    })
  })
})

describe('scanDiffDetailed', () => {
  const lines = ['+  SELECT 1 FROM t FOR UPDATE']
  const LEGACY = 'legacy/helper.ts'
  const diff = diffOf(
    { path: LEGACY, lines },
    { path: TESTS_DIR, lines },
    { path: 'src/db.ts', lines },
    { path: 'tests/keys/a.pem', lines: ['+x'], status: 'added' },
  )

  it('lists excluded hits apart and leaves the rest', () => {
    const { hits, excluded } = scanDiffDetailed(diff, undefined, SCOPE)
    expect(excluded.map((entry) => entry.file)).toEqual([LEGACY, TESTS_DIR])
    expect(hits.map((entry) => `${entry.rule}: ${entry.file}`)).toEqual([
      `${LOCK}: src/db.ts`,
      'key material: tests/keys/a.pem',
      'may change how tests run: tests/keys/a.pem',
    ])
  })

  it('excludes nothing without a scope', () => {
    const result = scanDiffDetailed(diff)
    expect(result.excluded).toEqual([])
    expect(result.hits).toHaveLength(5)
  })
})

describe('exemptable rule names', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../schemas/config.json', import.meta.url), 'utf8'),
  ) as {
    properties: {
      mergeAuthority: {
        properties: {
          alwaysHumanExclusions: { items: { properties: { rule: { enum: string[] } } } }
        }
      }
    }
  }
  const enumRules =
    schema.properties.mergeAuthority.properties.alwaysHumanExclusions.items.properties.rule.enum

  it('is the schema enum, and is every code-scope rule that is not a secret rule', () => {
    const expected = CONTENT_RULES.filter(
      (rule) =>
        rule.scope === 'code' && !rule.rule.startsWith('secret') && rule.rule !== 'private key',
    ).map((rule) => rule.rule)
    expect([...EXEMPTABLE_RULES].sort()).toEqual([...new Set(expected)].sort())
    expect([...enumRules].sort()).toEqual([...EXEMPTABLE_RULES].sort())
  })

  const config = (rule: string) => {
    const base = JSON.parse(
      readFileSync(new URL('../examples/config.example.json', import.meta.url), 'utf8'),
    ) as { mergeAuthority: Record<string, unknown> }
    base.mergeAuthority.alwaysHumanExclusions = [{ repo: 'o/r', rule, paths: ['fixtures/**'] }]
    return base
  }

  it('accepts an exemptable rule', () => {
    expect(validateConfigData(config(LOCK))).toEqual({ valid: true })
  })

  it.each([
    'secret token',
    'secret literal',
    'secret assignment',
    'private key',
    'workflow permissions',
    'pull_request_target',
    'secrets in a workflow',
    'migration',
    'CI workflow',
    'agent instructions',
    'policy or classifier file',
    'no such rule',
  ])('rejects %s', (rule) => {
    const result = validateConfigData(config(rule))
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors.map((error) => error.path)).toContain(
        '/mergeAuthority/alwaysHumanExclusions/0/rule',
      )
    }
  })

  it('rejects an entry with no paths or a bad repo', () => {
    const empty = config(LOCK)
    ;(empty.mergeAuthority.alwaysHumanExclusions as Array<Record<string, unknown>>)[0]!.paths = []
    expect(validateConfigData(empty).valid).toBe(false)
    const bad = config(LOCK)
    ;(bad.mergeAuthority.alwaysHumanExclusions as Array<Record<string, unknown>>)[0]!.repo = 'x'
    expect(validateConfigData(bad).valid).toBe(false)
  })
})
