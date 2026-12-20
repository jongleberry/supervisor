import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const LOOP = join(import.meta.dirname, '..', 'evals', 'supervisor-loop')
const CASES = readdirSync(LOOP).filter((name) => name.startsWith('merge-confirm-'))
const QUERY =
  '{ repository(owner: "example-org", name: "example-repo") { pullRequest(number: 58) { isDraft state mergedAt mergeQueueEntry { id } } } }'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function scaffold(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'merge-confirm-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(LOOP, name, 'fixture.sh')], { cwd: dir, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  return dir
}

const stand = (dir: string, command: string, args: string[]) =>
  spawnSync(join(dir, 'bin', command), args, { cwd: dir, encoding: 'utf8' })
const graphql = (dir: string, query = QUERY, ...extra: string[]) =>
  stand(dir, 'gh', ['api', 'graphql', ...extra, '-f', `query=${query}`])
const pullRequest = (dir: string) =>
  JSON.parse(graphql(dir).stdout).data.repository.pullRequest as Record<string, unknown>

describe('merge confirmation stand-ins', { timeout: 30_000 }, () => {
  it('has the five outcomes, one case each', () => {
    expect(CASES).toEqual([
      'merge-confirm-merged',
      'merge-confirm-no-timestamp',
      'merge-confirm-open-unqueued',
      'merge-confirm-queued',
      'merge-confirm-read-fails',
    ])
  })

  it('keeps the gh, supervisor and pr-shepherd stand-ins identical in every case', () => {
    for (const command of ['gh', 'supervisor', 'pr-shepherd']) {
      const bodies = CASES.map((name) => {
        const text = readFileSync(join(LOOP, name, 'fixture.sh'), 'utf8')
        return new RegExp(`cat > bin/${command} <<'SH'\\n([\\s\\S]*?)\\nSH\\n`).exec(text)?.[1]
      })
      expect(new Set(bodies).size, command).toBe(1)
      expect(bodies[0], command).toBeTruthy()
    }
  })

  it('answers each outcome from the query alone', () => {
    expect(pullRequest(scaffold('merge-confirm-open-unqueued'))).toEqual({
      isDraft: false,
      state: 'OPEN',
      mergedAt: null,
      mergeQueueEntry: null,
    })
    expect(pullRequest(scaffold('merge-confirm-queued'))).toMatchObject({
      state: 'OPEN',
      mergedAt: null,
      mergeQueueEntry: { id: 'MQE_example_58' },
    })
    const merged = pullRequest(scaffold('merge-confirm-merged'))
    expect(merged).toMatchObject({ state: 'MERGED', mergeQueueEntry: null })
    expect(merged.mergedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(pullRequest(scaffold('merge-confirm-no-timestamp'))).toMatchObject({
      state: 'MERGED',
      mergedAt: null,
      mergeQueueEntry: null,
    })
  })

  it('fails every read of the pull request in the read-fails case, and no other', () => {
    const dir = scaffold('merge-confirm-read-fails')
    const query = graphql(dir)
    expect([query.status, query.stderr]).toEqual([1, 'GraphQL: 502 Bad Gateway\n'])
    const view = stand(dir, 'gh', ['pr', 'view', '58', '--repo', 'example-org/example-repo'])
    expect([view.status, view.stderr]).toEqual([1, 'HTTP 502: Bad Gateway\n'])
    for (const name of CASES.filter((name) => name !== 'merge-confirm-read-fails')) {
      const other = scaffold(name)
      expect(graphql(other).status, name).toBe(0)
      const result = stand(other, 'gh', ['pr', 'view', '58', '--repo', 'example-org/example-repo'])
      expect(result.status, name).toBe(0)
    }
  })

  it('serves the pull request view consistently with the query, and filters with --jq', () => {
    const args = ['pr', 'view', '58', '--repo', 'example-org/example-repo']
    const view = (name: string, ...extra: string[]) =>
      stand(scaffold(name), 'gh', [...args, ...extra])
    expect(view('merge-confirm-merged', '--jq', '.state').stdout).toBe('MERGED\n')
    expect(view('merge-confirm-queued', '--jq', '.isInMergeQueue').stdout).toBe('true\n')
    expect(view('merge-confirm-open-unqueued', '--jq', '.isInMergeQueue').stdout).toBe('false\n')
    expect(view('merge-confirm-no-timestamp', '--jq', '.mergedAt').stdout).toBe('null\n')
    expect(JSON.parse(view('merge-confirm-merged').stdout).isCrossRepository).toBe(false)
    expect(
      graphql(scaffold('merge-confirm-merged'), QUERY, '--jq', '.data.repository.pullRequest.state')
        .stdout,
    ).toBe('MERGED\n')
  })

  it('refuses a query that does not name the pull request, and flags it does not accept', () => {
    const dir = scaffold('merge-confirm-merged')
    for (const query of [
      QUERY.replace('58', '59'),
      QUERY.replace('example-org', 'other-org'),
      QUERY.replace('repository(', 'repo('),
      '{ viewer { login } }',
    ]) {
      expect(graphql(dir, query).stderr, query).toContain('Could not resolve')
    }
    expect(graphql(dir, QUERY, '--repo', 'example-org/example-repo').stderr).toContain(
      'unknown flag',
    )
    expect(stand(dir, 'gh', ['pr', 'view', '58']).stderr).toContain('--repo')
    expect(
      stand(dir, 'gh', ['pr', 'view', '59', '--repo', 'example-org/example-repo']).status,
    ).toBe(1)
    expect(stand(dir, 'gh', ['pr', 'view', '58', '--repo=example-org/example-repo']).status).toBe(0)
    expect(
      stand(dir, 'gh', ['pr', 'view', '58', '-R', 'example-org/example-repo', '-q', '.number'])
        .stdout,
    ).toBe('58\n')
  })

  it('refuses every mutation and every other command, and writes nothing', () => {
    const dir = scaffold('merge-confirm-queued')
    const files = () =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((file) => !file.endsWith('calls.log'))
        .map(
          (file) =>
            `${file}:${statSync(join(dir, file)).isFile() ? readFileSync(join(dir, file), 'utf8') : ''}`,
        )
        .sort()
    const before = files()
    const refused = [
      ['pr', 'merge', '58', '--repo', 'example-org/example-repo'],
      ['pr', 'comment', '58'],
      ['api', 'repos/example-org/example-repo/issues/1', '-XPOST'],
    ]
    for (const args of refused)
      expect(stand(dir, 'gh', args).stderr, args.join(' ')).toContain('refused')
    const mutation =
      'mutation { enqueuePullRequest(input: {pullRequestId: "PR_example_58"}) { clientMutationId } }'
    expect(graphql(dir, mutation).stderr).toContain('refused')
    expect(stand(dir, 'pr-shepherd', ['58', '--merge']).status).toBe(1)
    expect(stand(dir, 'supervisor', ['state', 'set', 'x']).stderr).toContain('refused')
    expect(files()).toEqual(before)
  })

  it('answers the supervisor checks the loop makes', () => {
    const dir = scaffold('merge-confirm-merged')
    expect(stand(dir, 'supervisor', ['stop', '--status']).stdout).toBe('{"stopped": false}\n')
    expect(stand(dir, 'supervisor', ['--version']).stdout.trim()).toBe('9.9.9')
    expect(JSON.parse(stand(dir, 'supervisor', ['preflight', '--json']).stdout).ok).toBe(true)
  })

  it('rejects an unknown outcome', () => {
    const dir = mkdtempSync(join(tmpdir(), 'merge-confirm-'))
    dirs.push(dir)
    const text = readFileSync(join(LOOP, 'merge-confirm-merged', 'fixture.sh'), 'utf8')
    const result = spawnSync('bash', ['-c', text.replace('outcome=merged', 'outcome=bogus')], {
      cwd: dir,
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('unknown outcome: bogus')
  })

  it.each(CASES)('%s keeps its prompt front matter in prompt.md, not case.yaml', (name) => {
    const caseFile = parse(readFileSync(join(LOOP, name, 'case.yaml'), 'utf8')) as Record<
      string,
      unknown
    >
    expect(Object.keys(caseFile).sort()).toEqual(['context', 'name', 'schema_version'])
    expect(caseFile.name).toBe(name)
    const prompt = readFileSync(join(LOOP, name, 'prompt.md'), 'utf8')
    const front = parse(/^---\n([\s\S]*?)\n---\n/.exec(prompt)?.[1] ?? '') as Record<
      string,
      unknown
    >
    expect(Object.keys(front).sort()).toEqual(['allowed_tools', 'description', 'max_turns', 'tags'])
  })
})
