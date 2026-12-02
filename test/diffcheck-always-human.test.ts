import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf, hitsFor } from './helpers/diff.js'

const hits = (path: string, lines: string[] = ['+x'], extra = {}) =>
  hitsFor('always-human', { path, lines, ...extra })

const PIN = (name: string, sha: string) => `      - uses: ${name}@${sha.repeat(40)}`

describe('always-human path rules', () => {
  it.each([
    ['.github/workflows/ci.yml', 'CI workflow'],
    ['.github/actions/setup/action.yml', 'CI workflow'],
    ['.gitlab-ci.yml', 'CI workflow'],
    ['scripts/release.ts', 'release path'],
    ['release/notes.sh', 'release path'],
    ['tools/publish.sh', 'release path'],
    ['signing/sign.sh', 'signing path'],
    ['ci/codesign.sh', 'signing path'],
    ['certs/server.pem', 'key material'],
    ['.env', 'secrets file'],
    ['apps/web/.env.production', 'secrets file'],
    ['db/migrations/001_init.sql', 'migration'],
    ['src/payments/charge.ts', 'payments path'],
    ['src/billing.ts', 'payments path'],
    ['src/privacy/export.ts', 'privacy path'],
    ['AGENTS.md', 'agent instructions'],
    ['packages/web/CLAUDE.md', 'agent instructions'],
    ['.supervisor/approvals.yml', 'policy or classifier file'],
    ['pkg/.claude/classifiers/x/def.yml', 'policy or classifier file'],
  ])('%s is a %s hit', (path, rule) => {
    expect(hits(path)).toEqual([`${rule} ${path}`])
  })

  it.each([
    'src/index.ts',
    'docs/release-notes.md',
    'docs/privacy.md',
    'docs/payments/overview.md',
    '.env.example',
    'src/prepayments.ts',
    'scripts/check-release.ts',
    'docs/AGENTS-guide.md',
    'src/release-notes.ts',
  ])('%s is not a hit', (path) => {
    expect(hits(path)).toEqual([])
  })

  it('checks the old path of a rename and a delete', () => {
    expect(hits('src/old.sql', ['+x'], { status: 'renamed', from: 'db/migrations/1.sql' })).toEqual(
      ['migration src/old.sql'],
    )
    expect(hits('src/other.ts', [], { status: 'deleted' })).toEqual([])
    expect(hits('release/gone.sh', [], { status: 'deleted' })).toEqual([
      'release path release/gone.sh',
    ])
  })

  it('lets a workflow edit that only moves pinned actions through the path rule', () => {
    const lines = [`-${PIN('actions/checkout', 'a')}`, `+${PIN('actions/checkout', 'b')}`]
    expect(hits('.github/workflows/ci.yml', lines)).toEqual([])
  })

  it.each(['release.yml', 'publish.yml'])('lets a pinned bump through in %s', (name) => {
    const lines = [`-${PIN('actions/checkout', 'a')}`, `+${PIN('actions/checkout', 'b')}`]
    expect(hits(`.github/workflows/${name}`, lines)).toEqual([])
  })

  it('keeps the release rule for a release workflow with another change', () => {
    const lines = [`-${PIN('actions/checkout', 'a')}`, `+${PIN('actions/checkout', 'b')}`, '+x: 1']
    expect(hits('.github/workflows/release.yml', lines)).toContain(
      'release path .github/workflows/release.yml',
    )
  })

  it('keeps the path rule when pinned actions are swapped between steps', () => {
    const lines = [
      `-${PIN('actions/checkout', 'a')}`,
      `-${PIN('actions/cache', 'b')}`,
      `+${PIN('actions/cache', 'c')}`,
      `+${PIN('actions/checkout', 'd')}`,
    ]
    expect(hits('.github/workflows/ci.yml', lines)).toContain(
      'CI workflow .github/workflows/ci.yml',
    )
  })

  it('lets several bumps in one run of changes through', () => {
    const lines = [
      `-${PIN('actions/checkout', 'a')}`,
      `-${PIN('actions/cache', 'b')}`,
      `+${PIN('actions/checkout', 'c')}`,
      `+${PIN('actions/cache', 'd')}`,
    ]
    expect(hits('.github/workflows/ci.yml', lines)).toEqual([])
  })

  it.each([
    ['an added action', ['+' + PIN('actions/cache', 'b')]],
    ['a swapped action', [`-${PIN('actions/checkout', 'a')}`, `+${PIN('actions/cache', 'b')}`]],
    ['an unpinned ref', [`-${PIN('actions/checkout', 'a')}`, '+      - uses: actions/checkout@v4']],
    [
      'another change',
      [`-${PIN('actions/checkout', 'a')}`, `+${PIN('actions/checkout', 'b')}`, '+      - run: ls'],
    ],
  ])('keeps the path rule for %s', (_name, lines) => {
    expect(hits('.github/workflows/ci.yml', lines)).toContain(
      'CI workflow .github/workflows/ci.yml',
    )
  })

  it('keeps the path rule for a new workflow', () => {
    const lines = [`+${PIN('actions/checkout', 'a')}`, `+${PIN('actions/checkout', 'b')}`]
    expect(hits('.github/workflows/new.yml', lines, { status: 'added' })).toEqual([
      'CI workflow .github/workflows/new.yml',
    ])
  })
})

describe('always-human secrets are masked in the hit', () => {
  it.each([
    ['private key', '+const k = `-----BEGIN RSA PRIVATE KEY-----`', '+const k = `[redacted]`'],
    ['secret token', `+const t = '${'ghp_' + 'a'.repeat(36)}'`, "+const t = '[redacted]'"],
    ['secret literal', "+const apiKey = 'abcdefghijklmnop'", '+const [redacted]'],
  ])('masks the secret of a %s', (rule, line, text) => {
    const found = scanDiff(diffOf({ path: 'src/k.ts', lines: [line] }), ['always-human'])
    expect(found).toEqual([
      { check: 'always-human', rule, file: 'src/k.ts', answer: 'escalate', line: 1, text },
    ])
  })
})

describe('always-human content rules', () => {
  const ci = '.github/workflows/ci.yml'

  it.each([
    ['workflow permissions', ci, ['+permissions: write-all']],
    ['workflow permissions', ci, ['-permissions:']],
    ['workflow permissions', ci, ['+  contents: write']],
    ['pull_request_target', ci, ['+  pull_request_target:']],
    ['secrets in a workflow', ci, ['+        env: ${{ secrets.TOKEN }}']],
    ['secrets in a workflow', ci, ['+    secrets: inherit']],
    ['private key', 'src/k.ts', ['+const k = `-----BEGIN RSA PRIVATE KEY-----`']],
    ['secret token', 'src/k.ts', [`+const t = '${'ghp_' + 'a'.repeat(36)}'`]],
    ['secret token', 'src/k.ts', [`+const t = '${'AKIA' + 'A'.repeat(16)}'`]],
    ['secret literal', 'src/k.ts', ["+const apiKey = 'abcdefghijklmnop'"]],
    ['lock or isolation level', 'src/q.ts', ['+  select * from t FOR UPDATE']],
    ['lock or isolation level', 'src/q.ts', ['-  select * from t for no key update']],
    ['lock or isolation level', 'src/q.ts', ['+  query.forUpdate().skipLocked()']],
    ['lock or isolation level', 'src/q.ts', ['+  await sql`select pg_advisory_xact_lock(1)`']],
    ['lock or isolation level', 'src/q.ts', ['+  SET TRANSACTION ISOLATION LEVEL SERIALIZABLE']],
    ['lock or isolation level', 'src/q.ts', ["+  { isolationLevel: 'repeatable read' }"]],
    ['irreversible delete', 'src/q.ts', ['+  DROP TABLE users']],
    ['irreversible delete', 'src/q.ts', ['+  truncate table events']],
    ['irreversible delete', 'src/q.ts', ['+  delete from sessions']],
    ['irreversible delete', 'run.sh', ['+rm -rf "$DIR"']],
    ['irreversible delete', 'run.sh', ['+git push origin main --force']],
    ['irreversible delete', 'run.sh', ['+git reset --hard HEAD~3']],
    ['irreversible delete', 'run.sh', ['+aws s3 rm s3://bucket --recursive']],
  ])('%s: %s %j', (rule, path, lines) => {
    const found = hits(path, lines, { start: 10 })
    expect(found).toContain(`${rule} ${path}:10`)
  })

  it('prints the new line number for an add and the old one for a remove', () => {
    const lines = [' keep', '-permissions: read-all', '+permissions: write-all', ' tail']
    const found = scanDiff(diffOf({ path: ci, lines, start: 5 }), ['always-human'])
    expect(
      found.filter((hit) => hit.line !== undefined).map((hit) => [hit.line, hit.text]),
    ).toEqual([
      [6, '-permissions: read-all'],
      [6, '+permissions: write-all'],
    ])
  })

  it.each([
    ['a comment about permissions', ci, ['+      # permissions are set per job']],
    ['a read permission', ci, ['+  contents: read']],
    ['a pull_request trigger', ci, ['+  pull_request:']],
    ['a plain secret name outside CI', 'src/a.ts', ['+  const secretName = name']],
    ['pull_request_target outside CI', 'src/a.ts', ['+  // pull_request_target']],
    ['a removed secret reference', ci, ['-        env: ${{ secrets.TOKEN }}']],
    ['a removed delete', 'src/q.ts', ['-  DROP TABLE users']],
    ['serializable prose', 'src/a.ts', ['+  // the value must be serializable']],
    ['docs that mention a lock', 'docs/db.md', ['+Use FOR UPDATE and DROP TABLE carefully.']],
    ['a short literal', 'src/a.ts', ["+const token = 'abc'"]],
    ['rm without a recursive flag', 'run.sh', ['+rm file.txt']],
  ])('does not hit on %s', (_name, path, lines) => {
    const found = hits(path, lines)
    expect(found.filter((hit) => !hit.startsWith('CI workflow'))).toEqual([])
  })

  it('reports one hit per rule and place', () => {
    const renamed = { path: '.supervisor/approvals.yml', from: '.claude/approvals.yml' }
    expect(hits(renamed.path, ['+x'], { status: 'renamed', from: renamed.from })).toEqual([
      'policy or classifier file .supervisor/approvals.yml',
    ])
    expect(hits(ci, ['+permissions: write-all', '+  contents: write'])).toHaveLength(3)
  })
})
