import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { done } from './helpers/loop.js'
import { diffOf } from './helpers/diff.js'
import { BENIGN_DIFF, fakeGh, fixture, REPO } from './helpers/pull.js'
import type { RunProcess } from '../src/state/process.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function run(args: string[], runProcess?: RunProcess) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(['diff-check', ...args], {
    env: {},
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    startMcp: async () => undefined,
    runProcess: runProcess ?? (async () => done('')),
    shepherdStatus: async () => ({ action: 'merge', headSha: 'a'.repeat(40) }),
    now: () => new Date(0),
  })
  return { code, stdout: out.join(''), stderr: err.join('') }
}

async function diffFile(diff: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'diff-check-'))
  dirs.push(dir)
  const path = join(dir, 'change.diff')
  await writeFile(path, diff)
  return path
}

const FLAKY = diffOf(
  { path: 'test/a.test.ts', lines: ['+it.skip("x", () => {})'], start: 4 },
  { path: 'db/migrations/1.sql', lines: ['+DROP TABLE t'], status: 'added' },
)

describe('supervisor diff-check', () => {
  it('prints each hit with its file and line and exits 1', async () => {
    const result = await run(['--diff', await diffFile(FLAKY)])
    expect(result.code).toBe(1)
    expect(result.stdout.split('\n').filter(Boolean)).toEqual([
      'always-human: migration: db/migrations/1.sql [escalate]',
      'always-human: irreversible delete: db/migrations/1.sql:1: +DROP TABLE t [escalate]',
      'flake-fix trade-off: adds a skip: test/a.test.ts:4: +it.skip("x", () => {}) [escalate]',
    ])
  })

  it('runs one check, and prints JSON', async () => {
    const path = await diffFile(FLAKY)
    const result = await run(['--diff', path, '--check', 'tradeoff', '--json'])
    expect(result.code).toBe(1)
    expect(JSON.parse(result.stdout).hits).toEqual([
      {
        check: 'tradeoff',
        rule: 'adds a skip',
        file: 'test/a.test.ts',
        answer: 'escalate',
        line: 4,
        text: '+it.skip("x", () => {})',
      },
    ])
  })

  it('prints the answer of an uncertain hit, in text and JSON, and still exits 1', async () => {
    const diff = diffOf({ path: 'vitest.config.ts', lines: ['+  testTimeout: 5000,'], start: 2 })
    const path = await diffFile(diff)
    const text = await run(['--diff', path])
    expect(text.code).toBe(1)
    expect(text.stdout).toBe(
      'flake-fix trade-off: raises a timeout: vitest.config.ts:2: +testTimeout: 5000, (was: none) [uncertain]\n',
    )
    const json = await run(['--diff', path, '--json'])
    expect(json.code).toBe(1)
    expect(JSON.parse(json.stdout).hits).toEqual([
      expect.objectContaining({
        rule: 'raises a timeout',
        answer: 'uncertain',
        context: ['+  testTimeout: 5000,'],
      }),
    ])
  })

  it('says in its help what escalate and uncertain mean', async () => {
    const result = await run(['--bogus'])
    expect(result.stderr).toContain('"uncertain" matched but is not')
    expect(result.stderr).not.toContain('A hit escalates whatever the policy says')
  })

  it('exits 0 when nothing hits', async () => {
    const result = await run(['--diff', await diffFile(BENIGN_DIFF)])
    expect(result).toEqual({ code: 0, stdout: 'No hits.\n', stderr: '' })
  })

  it.each([
    ['empty', '', 'is empty'],
    ['blank', '\n  \n', 'is empty'],
    ['not a diff', 'hello\nworld\n', "no 'diff --git' header"],
    [
      'truncated',
      'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,3 @@\n ctx\n',
      'truncated',
    ],
    [
      'longer than its hunk header says',
      'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n+c\n',
      'more lines',
    ],
  ])('exits 2 for a --diff file that is %s', async (_name, text, message) => {
    const result = await run(['--diff', await diffFile(text)])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain(message)
    expect(result.stdout).toBe('')
  })

  it('reads a diff with an omitted count and a no-newline marker', async () => {
    const diff =
      'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n'
    const result = await run(['--diff', await diffFile(diff)])
    expect(result).toEqual({ code: 0, stdout: 'No hits.\n', stderr: '' })
  })

  it('reads the pull request diff through gh', async () => {
    const { run: gh, calls } = fakeGh(fixture({ diff: FLAKY }))
    const result = await run([REPO, '7'], gh)
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('always-human: migration')
    expect(calls).toEqual([
      ['api', '-H', 'Accept: application/vnd.github.diff', `repos/${REPO}/pulls/7`],
    ])
  })

  it('exits 2 when the diff cannot be read', async () => {
    const missing = await run(['--diff', '/nonexistent/change.diff'])
    expect(missing.code).toBe(2)
    expect(missing.stderr).toContain('ENOENT')
    const { run: gh } = fakeGh(fixture({ diffCode: 1 }))
    const refused = await run([REPO, '7'], gh)
    expect(refused.code).toBe(2)
    expect(refused.stderr).toContain('the diff may be too large')
  })

  it.each([
    [[], 'Expected <owner>/<repo> <pr>, or --diff <file>.'],
    [[REPO], 'Expected <owner>/<repo> <pr>, or --diff <file>.'],
    [[REPO, '7', 'x'], 'Expected <owner>/<repo> <pr>, or --diff <file>.'],
    [['nope', '7'], "'nope' must look like <owner>/<repo>."],
    [[REPO, 'x'], "'x' must be a pull request number."],
    [['--diff', 'f', REPO, '7'], '--diff cannot be combined with <owner>/<repo> <pr>.'],
    [['--check', 'nothing', '--diff', 'f'], '--check must be one of: always-human, tradeoff.'],
    [['--wat'], 'Unknown or incomplete option: --wat'],
    [['--diff'], 'Unknown or incomplete option: --diff'],
  ])('rejects %j', async (args, message) => {
    const result = await run(args)
    expect(result.code).toBe(2)
    expect(result.stderr).toContain(message)
    expect(result.stderr).toContain('Usage:')
  })

  it('is listed in the top-level help', async () => {
    const out: string[] = []
    await runCli(['--help'], {
      env: {},
      stdout: (text) => out.push(text),
      stderr: () => {},
      startMcp: async () => undefined,
      runProcess: async () => done(''),
      shepherdStatus: async () => ({ action: 'merge', headSha: '' }),
      now: () => new Date(0),
    })
    expect(out.join('')).toContain('diff-check <owner>/<repo> <pr>')
  })
})
