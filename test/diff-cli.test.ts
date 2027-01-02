import { rm, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { DELETED_TEST, diffOf } from './helpers/diff.js'
import { REPO, scratchRepo } from './helpers/scratch-repo.js'
import { done } from './helpers/loop.js'
import type { RunProcess } from '../src/lib/process.js'

const removals: Array<() => Promise<void>> = []
afterEach(async () => {
  await Promise.all(removals.splice(0).map((remove) => remove()))
})

async function run(args: string[], runProcess: RunProcess = async () => done(''), env = {}) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(args, {
    env,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    startMcp: async () => undefined,
    runProcess,
    shepherdStatus: async () => ({ action: 'merge' }),
    now: () => new Date(0),
  })
  return { code, stdout: out.join(''), stderr: err.join('') }
}

/** A pull request of a scratch repository, and how to run a command on it. */
async function pull(files: Record<string, string>) {
  const repo = await scratchRepo()
  removals.push(repo.remove)
  const head = await repo.pullRequest(files)
  return { head, run: (...args: string[]) => run(args, repo.github(head), repo.env) }
}

async function diffFile(diff: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'supervisor-diff-cli-'))
  removals.push(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'change.diff'), diff)
  return join(dir, 'change.diff')
}

describe('supervisor diff', () => {
  it("prints a pull request's diff, or the diff with its commits as JSON", async () => {
    const { head, run: on } = await pull({ 'a.ts': 'two\n' })
    const text = await on('diff', REPO, '7')
    expect(text).toMatchObject({ code: 0, stderr: '' })
    expect(text.stdout).toMatch(/^diff --git a\/a\.ts b\/a\.ts\n[\s\S]*-one\n\+two\n$/)
    const json = await on('diff', REPO, '7', '--json')
    expect(JSON.parse(json.stdout)).toMatchObject({ diff: text.stdout, headSha: head })
  })

  it('exits 2 when the diff cannot be read', async () => {
    const failing: RunProcess = async () => ({ code: 1, stdout: '', stderr: 'no network' })
    const result = await run(['diff', REPO, '7'], failing)
    expect(result).toMatchObject({ code: 2, stdout: '' })
    expect(result.stderr).toContain('no network')
  })
})

describe('supervisor diff-questions', () => {
  it('lists the questions of a pull request', async () => {
    const { run: on } = await pull({ 'a.test.ts': 'it.skip("adds", () => {})\n' })
    const result = await on('diff-questions', REPO, '7')
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('test-skips (haiku): a.test.ts: Does this change stop a test')
  })

  it('prints all a classifier needs as JSON', async () => {
    const result = await run(['diff-questions', '--diff', await diffFile(DELETED_TEST), '--json'])
    expect(JSON.parse(result.stdout)).toEqual({
      questions: [
        {
          name: 'test-removals',
          key: expect.stringMatching(/^supervisor\/test-removals#[0-9a-f]{12}$/),
          rule: 'may remove a test',
          description: 'Does this change stop checking a behavior that the code still has?',
          file: 'test/a.test.ts',
          model: 'haiku',
          outputs: { found: { type: 'criteria', values: ['yes', 'no', 'unsure'] } },
          input: expect.stringContaining(DELETED_TEST.trimEnd()),
        },
      ],
      escalated: [],
    })
  })

  it('counts the other files a question is about', async () => {
    const lines = ['+next()']
    const diff = diffOf({ path: 'test/a.test.ts', lines }, { path: 'test/b.test.ts', lines })
    const result = await run(['diff-questions', '--diff', await diffFile(diff)])
    expect(result.stdout).toContain('(haiku): test/a.test.ts and 1 more changed files: Does')
  })

  it('says which test change goes to a person, and when there is nothing to ask', async () => {
    const lines = Array<string>(120).fill('+' + 'a'.repeat(999))
    const long = await diffFile(diffOf({ path: 'test/a.test.ts', lines }))
    expect((await run(['diff-questions', '--diff', long])).stdout).toMatch(
      /^goes to a person: test trade-off: test change no classifier can read: test\/a\.test\.ts: .*\n$/,
    )
    const source = await diffFile(diffOf({ path: 'src/a.ts', lines: ['+code()'] }))
    expect(await run(['diff-questions', '--diff', source])).toMatchObject({
      code: 0,
      stdout: 'No questions.\n',
    })
  })

  it('exits 2 for an empty file', async () => {
    const result = await run(['diff-questions', '--diff', await diffFile('\n')])
    expect(result).toMatchObject({ code: 2, stdout: '' })
    expect(result.stderr).toContain('is empty, so no diff was checked.')
  })
})

describe.each(['diff', 'diff-questions'])('the usage of supervisor %s', (command) => {
  it('prints help', async () => {
    const result = await run([command, '--help'])
    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(result.stdout).toContain(`supervisor ${command} <owner>/<repo> <pr>`)
  })

  it.each([
    [['--nope'], "Unknown option '--nope'"],
    [[], 'Expected <owner>/<repo> <pr>'],
    [[REPO, '7', 'more'], 'Expected <owner>/<repo> <pr>'],
    [['app', '7'], "'app' must look like <owner>/<repo>."],
    [[REPO, '0'], "'0' must be a pull request number."],
  ])('refuses %j', async (args, message) => {
    const result = await run([command, ...args])
    expect(result).toMatchObject({ code: 2, stdout: '' })
    expect(result.stderr).toContain(message)
    expect(result.stderr).toContain('Usage:')
  })
})
