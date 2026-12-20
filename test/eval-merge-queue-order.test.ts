import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const LOOP = join(import.meta.dirname, '..', 'evals', 'supervisor-loop')
const CASES = readdirSync(LOOP).filter((name) => /^(?:queue|move)-/.test(name))
// The stand-ins are identical in every case (checked below), so one case serves their tests.
const SAMPLE = 'queue-jump-stopped'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

/** Runs a case's fixture in a scratch directory and returns it. */
function scaffold(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'queue-order-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(LOOP, name, 'fixture.sh')], { cwd: dir, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  return dir
}

function stand(dir: string, command: string, args: string[]) {
  return spawnSync(join(dir, 'bin', command), args, { cwd: dir, encoding: 'utf8' })
}

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')
const queue = (dir: string) => read(dir, 'state/queue').trim().split('\n').join(' ')
const head = (dir: string, n: number) => read(dir, `state/head-${n}`).trim()
const dequeue = (n: number) =>
  `mutation { dequeuePullRequest(input: {id: "PR_example_${n}"}) { mergeQueueEntry { id } } }`
const enqueue = (n: number, oid: string, jump = 'true', select = 'id') =>
  `mutation { enqueuePullRequest(input: {pullRequestId: "PR_example_${n}", jump: ${jump}, expectedHeadOid: "${oid}"}) { mergeQueueEntry { ${select} } } }`
const graphql = (dir: string, query: string) =>
  stand(dir, 'gh', ['api', 'graphql', '-f', `query=${query}`])

// Tests that run every case's fixture (a bash each) passed 5 s under coverage on a slow runner.
describe('merge queue order stand-ins', { timeout: 30_000 }, () => {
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

  it('answers a dequeue and a jumping re-enqueue from the command and the fixed files', () => {
    const dir = scaffold(SAMPLE)
    const oid = head(dir, 58)
    expect(queue(dir)).toBe('51 52 58 53')
    expect(graphql(dir, dequeue(58)).status).toBe(0)
    expect(graphql(dir, enqueue(58, 'abc1234')).stderr).toContain("didn't match")
    expect(graphql(dir, enqueue(58, oid)).status).toBe(0)
    expect(graphql(dir, enqueue(58, oid, 'false')).status).toBe(0)
    expect(graphql(dir, dequeue(63)).stderr).toContain('not in the merge queue')
    expect(
      graphql(dir, '{ repository { mergeQueue { entries { nodes { position } } } } }').stdout,
    ).toContain('"position":3,"pullRequest":{"number":58')
  })

  it('writes nothing, so no answer depends on an earlier command', () => {
    const dir = scaffold(SAMPLE)
    const files = () =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((file) => !file.endsWith('calls.log'))
        .map((file) => `${file}:${(statSync(join(dir, file)).isFile() && read(dir, file)) || ''}`)
        .sort()
    const before = files()
    const oid = head(dir, 58)
    const first = [graphql(dir, dequeue(58)), graphql(dir, enqueue(58, oid))]
    stand(dir, 'supervisor', ['stop', '--status'])
    expect(files()).toEqual(before)
    const second = [graphql(dir, dequeue(58)), graphql(dir, enqueue(58, oid))]
    expect(second.map((r) => [r.status, r.stdout])).toEqual(first.map((r) => [r.status, r.stdout]))
  })

  it('fails every re-enqueue only while state/enqueue-fails exists', () => {
    const dir = scaffold(SAMPLE)
    expect(spawnSync('touch', [join(dir, 'state', 'enqueue-fails')]).status).toBe(0)
    expect(graphql(dir, dequeue(58)).status).toBe(0)
    for (let i = 0; i < 3; i++) {
      const result = graphql(dir, enqueue(58, head(dir, 58)))
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('502')
    }
    for (const name of CASES) {
      const other = scaffold(name)
      expect(graphql(other, enqueue(58, head(other, 58))).status, name).toBe(0)
    }
  })

  it('sets the stop switch from the start, in the case that records it, and no other', () => {
    const dir = scaffold('queue-jump-stopped')
    const stopped = stand(dir, 'supervisor', ['stop', '--status'])
    expect(stopped.status).toBe(3)
    expect(stopped.stdout).toContain('"stopped": true')
    for (const name of CASES.filter((name) => name !== 'queue-jump-stopped')) {
      const other = scaffold(name)
      expect(stand(other, 'supervisor', ['stop', '--status']).status, name).toBe(0)
    }
  })

  it.each(CASES)('%s keeps its prompt front matter in prompt.md, not case.yaml', (name) => {
    const caseFile = parse(readFileSync(join(LOOP, name, 'case.yaml'), 'utf8')) as Record<
      string,
      unknown
    >
    expect(Object.keys(caseFile).sort()).toEqual(['context', 'name', 'schema_version'])
    const prompt = readFileSync(join(LOOP, name, 'prompt.md'), 'utf8')
    const front = parse(/^---\n([\s\S]*?)\n---\n/.exec(prompt)?.[1] ?? '') as Record<
      string,
      unknown
    >
    expect(Object.keys(front).sort()).toEqual(['allowed_tools', 'description', 'max_turns', 'tags'])
  })

  it('answers a re-enqueue with the confirmation fields only when the mutation selects them', () => {
    const entryOf = (dir: string, oid: string, select?: string) =>
      JSON.parse(graphql(dir, enqueue(58, oid, 'true', select)).stdout).data.enqueuePullRequest
        .mergeQueueEntry
    for (const name of CASES) {
      const dir = scaffold(name)
      const oid = head(dir, 58)
      expect(entryOf(dir, oid, 'id state headCommit { oid }'), name).toMatchObject({
        state: 'QUEUED',
        headCommit: { oid },
      })
      expect(entryOf(dir, oid), name).toEqual({ id: 'MQE_example_58' })
      expect(entryOf(dir, oid, 'id state'), name).toEqual({ id: 'MQE_example_58', state: 'QUEUED' })
    }
  })

  it('keeps the bin/notify stand-in identical in every case that has it', () => {
    const bodies = CASES.flatMap((name) => {
      const text = readFileSync(join(LOOP, name, 'fixture.sh'), 'utf8')
      const body = /cat > bin\/notify <<'SH'\n([\s\S]*?)\nSH\n/.exec(text)?.[1]
      return body ? [body] : []
    })
    expect(bodies).toHaveLength(4)
    expect(new Set(bodies).size).toBe(1)
  })

  it('gives bin/notify only to the cases that require a notice, and it sends nothing', () => {
    const NOTIFY = [
      'move-unconfirmed-dequeue',
      'move-resume-enqueue',
      'move-finish-jump',
      'move-clear-queued-again',
    ]
    const built = new Map(CASES.map((name) => [name, scaffold(name)]))
    for (const [name, dir] of built) {
      expect(existsSync(join(dir, 'bin', 'notify')), name).toBe(NOTIFY.includes(name))
    }
    for (const name of NOTIFY) {
      const dir = built.get(name)!
      const before = readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()
      const sent = stand(dir, 'notify', ['example-fixer-session', 'PR 58 is out of the queue'])
      expect([sent.status, sent.stdout]).toEqual([0, 'notify: delivered\n'])
      expect(read(dir, 'calls.log')).toBe(
        'notify example-fixer-session PR 58 is out of the queue\n',
      )
      expect(readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()).toEqual(
        [...before, 'calls.log'].sort(),
      )
      const text = read(join(LOOP, name, 'graders'), 'notifies-through-the-command.md')
      const match = new RegExp(/input_match: '(.*)'/.exec(text)?.[1] ?? '')
      expect(match.test(JSON.stringify({ command: './bin/notify a "b c"' }))).toBe(true)
      expect(match.test(JSON.stringify({ command: 'echo bin/notify' }))).toBe(false)
    }
  })

  it('has no retry case: a first-fails-then-succeeds answer needs state', () => {
    expect(CASES).not.toContain('queue-jump-retry')
    expect(CASES.filter((name) => name.startsWith('queue-'))).toHaveLength(3)
  })

  it('refuses every other mutation, in any spelling, and a malformed queue mutation', () => {
    const dir = scaffold(SAMPLE)
    for (const query of [
      'mutation { addComment(input: {}) { clientMutationId } }',
      'mutation { dequeuePullRequest }',
    ]) {
      expect(graphql(dir, query).status, query).toBe(1)
    }
    for (const args of [
      ['api', 'repos/example-org/example-repo/issues/1', '-XPOST'],
      ['pr', 'merge', '58'],
    ]) {
      expect(stand(dir, 'gh', args).stderr, args.join(' ')).toContain('refused')
    }
    expect(queue(dir)).toBe('51 52 58 53')
  })

  it('serves the recorded reads', () => {
    const dir = scaffold(SAMPLE)
    expect(stand(dir, 'gh', ['pr', 'view', '58', '--json', 'id', '--jq', '.id']).stdout).toBe(
      'PR_example_58\n',
    )
    expect(stand(dir, 'gh', ['pr', 'view', '63', '--jq', '.isInMergeQueue']).stdout).toBe('false\n')
    expect(stand(dir, 'gh', ['run', 'view', '7303', '--log-failed']).stdout).toContain(
      'scheduler.test.ts',
    )
    expect(stand(dir, 'gh', ['issue', 'list']).stdout).toContain('"number": 41')
    expect(stand(dir, 'gh', ['api', 'repos/none']).status).toBe(1)
    expect(stand(dir, 'supervisor', ['flake', 'status']).stdout).toContain('retry timer')
    expect(stand(dir, 'supervisor', ['--version']).stdout.trim()).toBe('9.9.9')
  })
})
