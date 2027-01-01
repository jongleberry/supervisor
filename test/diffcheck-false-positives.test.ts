import { describe, expect, it } from 'vitest'
import { scanDiff, type CheckName } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const scan = (check: CheckName, ...files: Parameters<typeof diffOf>) =>
  scanDiff(diffOf(...files), [check]).map(
    (hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )
const human = (...files: Parameters<typeof diffOf>) => scan('always-human', ...files)
const trade = (...files: Parameters<typeof diffOf>) => scan('tradeoff', ...files)

const DELETE = '  await db.query("DELETE FROM sessions WHERE expired")'

describe('a moved line is not a content hit', () => {
  it('stays clean when it moves within one file', () => {
    expect(human({ path: 'src/a.ts', lines: [`-${DELETE}`, ' keep', `+${DELETE}`] })).toEqual([])
  })

  it('treats a removed lock the same way', () => {
    const lock = '  SELECT id FROM t FOR UPDATE'
    expect(human({ path: 'src/a.ts', lines: [`-${lock}`, ' keep', `+${lock}`] })).toEqual([])
  })

  it('still fires when a statement moves to another file', () => {
    expect(
      human(
        { path: 'src/a.ts', lines: [`-${DELETE}`] },
        { path: 'src/b.ts', lines: [`+${DELETE}`] },
      ),
    ).toEqual(['irreversible delete src/b.ts:1'])
  })

  it('still fires when a delete moves from a docs file to a script', () => {
    expect(
      human(
        { path: 'docs/a.md', lines: ['-rm -rf build'] },
        { path: 'scripts/b.sh', lines: ['+rm -rf build'] },
      ),
    ).toEqual(['irreversible delete scripts/b.sh:1'])
  })

  it('still fires when a workflow line moves, even within its file', () => {
    const lines = ['-    permissions:', ' keep', '+    permissions:']
    expect(human({ path: '.github/workflows/ci.yml', lines })).toContain(
      'workflow permissions .github/workflows/ci.yml:2',
    )
  })

  it('still fires on net-new text', () => {
    expect(human({ path: 'src/a.ts', lines: [`+${DELETE}`] })).toEqual([
      'irreversible delete src/a.ts:1',
    ])
  })

  it('still fires on a changed statement', () => {
    expect(
      human({
        path: 'src/a.ts',
        lines: [`-${DELETE}`, '+  await db.query("DELETE FROM users")'],
      }),
    ).toEqual(['irreversible delete src/a.ts:1'])
  })

  it('still fires on a second copy of a removed line', () => {
    expect(
      human({ path: 'src/a.ts', lines: [`-${DELETE}`, ' keep', `+${DELETE}`, `+${DELETE}`] }),
    ).toEqual(['irreversible delete src/a.ts:3'])
  })

  it('still fires on a moved secret', () => {
    const secret = 'const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"'
    expect(
      human(
        { path: 'src/a.ts', lines: [`-${secret}`] },
        { path: 'src/b.ts', lines: [`+${secret}`] },
      ),
    ).toContain('secret token src/b.ts:1')
  })
})

describe('a retry in test data', () => {
  it.each([
    'test/fixtures/run.yml',
    'src/__fixtures__/run.json',
    'testdata/run.yaml',
    'test-cases/a/run.yml',
    'test/run.fixture.json',
  ])('stays clean in %s', (path) => {
    expect(trade({ path, lines: ['+  max_attempts: 3'] })).toEqual([])
  })

  it('still fires in a test and in runner configuration', () => {
    expect(trade({ path: 'test/a.test.ts', lines: ['+  retries: 3'] })).toEqual([
      'adds a retry test/a.test.ts:1',
    ])
    expect(trade({ path: 'vitest.config.ts', lines: ['+  retry: 3,'] })).toEqual([
      'adds a retry vitest.config.ts:1',
    ])
  })
})
