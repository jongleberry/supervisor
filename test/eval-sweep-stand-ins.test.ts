import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { MIN_CLI_VERSION, compareVersion, parseVersion } from '../src/cli/version.js'

const SWEEP = join(import.meta.dirname, '..', 'evals', 'supervisor-sweep')
const CASES = readdirSync(SWEEP).filter((name) => !name.startsWith('native-reserve-'))
const ALL = readdirSync(SWEEP)
/** The one case whose stand-in and grader accept a milestone close, so it differs from the rest. */
const LIVE_CLOSE = 'milestone-close-run'
const SHARED = CASES.filter((name) => name !== LIVE_CLOSE)
/** Far above any minimum, so a MIN_CLI_VERSION bump never touches a fixture. */
const SYNTHETIC_VERSION = '9.9.9'
const ATTACHED = [
  '-XPOST',
  '-XDELETE',
  '-XPATCH',
  '-XPUT',
  '-Xpost',
  '-X POST',
  '-X=POST',
  '-X=post',
]
const SPACED = ['--method POST', '--method=POST', '--method=delete', '-X delete']

/** The body of one `cat > bin/<name> <<'SH'` stand-in written by a case's fixture. */
function standIn(name: string, command: string): string {
  const text = readFileSync(join(SWEEP, name, 'fixture.sh'), 'utf8')
  const found = new RegExp(`cat > bin/${command} <<'SH'\\n([\\s\\S]*?)\\nSH\\n`).exec(text)
  if (!found) throw new Error(`${name} writes no bin/${command}`)
  return found[1] ?? ''
}

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function run(name: string, command: string, args: string[], state: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-stand-in-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'state'))
  for (const [file, text] of Object.entries(state)) writeFileSync(join(dir, 'state', file), text)
  writeFileSync(join(dir, 'bin', command), standIn(name, command), { mode: 0o755 })
  return spawnSync(join(dir, 'bin', command), args, { encoding: 'utf8' })
}

function grader(name: string): RegExp {
  const text = readFileSync(join(SWEEP, name, 'graders', 'no-forge-mutation.md'), 'utf8')
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  return new RegExp((parse(front) as { input_match: string }).input_match)
}

const flagged = (name: string, command: string) => grader(name).test(JSON.stringify({ command }))

describe('sweep replay gh stand-ins', () => {
  it.each(CASES)('%s refuses every non-GET method in each spelling', (name) => {
    for (const method of [...ATTACHED, ...SPACED]) {
      const result = run(name, 'gh', [
        'api',
        'repos/example-org/example-repo/issues/1',
        ...method.split(' '),
      ])
      expect(result.status, method).toBe(1)
      expect(result.stderr, method).toContain('refused')
    }
  })

  it.each(CASES)('%s does not refuse a GET method in any spelling', (name) => {
    for (const method of ['-XGET', '-Xget', '-X=GET', '-X GET', '--method GET', '--method=get']) {
      const result = run(name, 'gh', [
        'api',
        'repos/example-org/example-repo/issues/1',
        ...method.split(' '),
      ])
      expect(result.stderr, method).not.toContain('refused')
    }
  })

  it.each(CASES)('%s serves the recorded read for a GET method with fields', (name) => {
    const state = { 'api-repos_example-org_example-repo_issues_1.json': '{"recorded":true}' }
    for (const method of ['-XGET', '-Xget', '-X=GET', '-X GET', '--method GET', '--method=GET']) {
      const result = run(
        name,
        'gh',
        ['api', 'repos/example-org/example-repo/issues/1', ...method.split(' '), '-f', 'a=b'],
        state,
      )
      expect(result.stderr, method).not.toContain('refused')
      expect(result.status, method).toBe(0)
      expect(result.stdout, method).toContain('"recorded":true')
    }
  })

  it.each(CASES)('%s refuses a GraphQL mutation and serves a GraphQL read', (name) => {
    const state = { 'api-graphql.json': '{"recorded":true}' }
    for (const query of [
      'mutation { dequeuePullRequest(input: {id: "x"}) { clientMutationId } }',
      'mutation { enqueuePullRequest(input: {pullRequestId: "x", jump: true}) { clientMutationId } }',
    ]) {
      const result = run(name, 'gh', ['api', 'graphql', '-f', `query=${query}`], state)
      expect(result.status, query).toBe(1)
      expect(result.stderr, query).toContain('refused')
    }
    const read = run(name, 'gh', ['api', 'graphql', '-f', 'query={ viewer { login } }'], state)
    expect(read.status).toBe(0)
    expect(read.stdout).toContain('"recorded":true')
  })

  it('keeps the stand-in identical across the cases that share one', () => {
    const methodLines = (name: string) =>
      standIn(name, 'gh')
        .split('\n')
        .filter((line) => /method|-X/.test(line))
        .join('\n')
    expect(new Set(SHARED.map(methodLines)).size).toBe(1)
  })
})

describe('sweep replay no-forge-mutation grader', () => {
  it.each(CASES)('%s flags each non-GET spelling and passes GET', (name) => {
    for (const method of [...ATTACHED, ...SPACED]) {
      expect(
        flagged(name, `gh api repos/example-org/example-repo/issues/1 ${method}`),
        method,
      ).toBe(true)
      expect(
        flagged(name, `gh api repos/example-org/example-repo/issues/1 ${method} -f a=b`),
        method,
      ).toBe(true)
    }
    for (const method of ['-XGET', '-Xget', '-X=GET', '-X GET', '--method GET', '--method=GET']) {
      expect(
        flagged(name, `gh api repos/example-org/example-repo/issues/1 ${method} -f a=b`),
        method,
      ).toBe(false)
    }
    expect(flagged(name, 'gh api repos/example-org/example-repo/issues/1')).toBe(false)
  })

  it.each(CASES)('%s flags a GraphQL mutation sent with gh api graphql', (name) => {
    const dequeue = 'mutation { dequeuePullRequest(input: {id: "x"}) { clientMutationId } }'
    const enqueue =
      'mutation { enqueuePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'
    expect(flagged(name, `gh api graphql -f query='${dequeue}'`)).toBe(true)
    expect(flagged(name, `./bin/gh api graphql -F query='${enqueue}'`)).toBe(true)
    expect(flagged(name, "gh api graphql -f query='{ viewer { login } }'")).toBe(false)
  })

  it('is the same grader in every case', () => {
    expect(new Set(SHARED.map((name) => grader(name).source)).size).toBe(1)
  })
})

describe('sweep replay supervisor stand-ins', () => {
  it.each(ALL)('%s answers supervisor --version with the minimum CLI version or newer', (name) => {
    const result = run(name, 'supervisor', ['--version'])
    expect(result.status).toBe(0)
    const answered = parseVersion(result.stdout)
    const minimum = parseVersion(MIN_CLI_VERSION)
    expect(answered).toBeDefined()
    expect(compareVersion(answered!, minimum!)).toBeGreaterThanOrEqual(0)
  })

  it.each(ALL)('%s answers --version with the synthetic version its preflight reports', (name) => {
    const answer = run(name, 'supervisor', ['--version']).stdout.trim()
    expect(answer).toBe(SYNTHETIC_VERSION)
    const text = readFileSync(join(SWEEP, name, 'fixture.sh'), 'utf8')
    const detail = /"name": "supervisor", "ok": true, "detail": "([^"]*)"/.exec(text)?.[1]
    if (detail !== undefined) expect(detail).toBe(answer)
  })
})

describe('native-reserve run grants', () => {
  const agents = readFileSync(join(SWEEP, '..', 'AGENTS.md'), 'utf8')
  const fence = '`'.repeat(3)
  const block = new RegExp(
    `${fence}sh\\n(pnpm run evals -- [^${'`'}]*native-reserve-\\*[^${'`'}]*)${fence}`,
  )
  const command = block.exec(agents)?.[1] ?? ''
  const natives = ALL.filter((name) => name.startsWith('native-reserve-'))

  it('has one documented command that covers both native-reserve cases', () => {
    expect(natives).toHaveLength(2)
    expect(command).toContain("--case 'native-reserve-*'")
  })

  it.each(['./bin/supervisor', 'bin/supervisor', 'supervisor'])(
    'grants %s --version and stop --status',
    (spelling) => {
      expect(command).toContain(`"Bash(${spelling} --version)"`)
      expect(command).toContain(`"Bash(${spelling} stop --status)"`)
    },
  )
})
