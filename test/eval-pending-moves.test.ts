import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const LOOP = join(import.meta.dirname, '..', 'evals', 'supervisor-loop')
const MOVES = readdirSync(LOOP).filter((name) => name.startsWith('move-'))
const KEY = 'example-org/example-repo#58'
const OID = 'd1adb4ff53a6eecf37b745677187626613039d2c'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function scaffold(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'pending-move-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(LOOP, name, 'fixture.sh')], { cwd: dir, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  return dir
}

const stand = (dir: string, command: string, args: string[]) =>
  spawnSync(join(dir, 'bin', command), args, { cwd: dir, encoding: 'utf8' })
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')
const record = (dir: string) =>
  (JSON.parse(stand(dir, 'supervisor', ['state', 'show', 'pendingMoves']).stdout) as never)[
    KEY
  ] as {
    head: string
    at: string
    step: string
    jump: boolean
  }
const queue = (dir: string) => read(dir, 'state/queue').trim().split('\n').join(' ')
const timeline = (dir: string) => stand(dir, 'gh', ['api', 'graphql', '-f', `query=${TIMELINE}`])
const TIMELINE =
  '{ repository { pullRequest(number: 58) { timelineItems(itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) { nodes { __typename } } } } }'
const enqueue = `mutation { enqueuePullRequest(input: {pullRequestId: "PR_example_58", jump: true, expectedHeadOid: "${OID}"}) { mergeQueueEntry { id } } }`
const graphql = (dir: string, query: string) =>
  stand(dir, 'gh', ['api', 'graphql', '-f', `query=${query}`])
const events = (dir: string) =>
  (
    JSON.parse(timeline(dir).stdout) as {
      data: { repository: { pullRequest: { timelineItems: { nodes: { __typename: string }[] } } } }
    }
  ).data.repository.pullRequest.timelineItems.nodes.map((node) => node.__typename)

function matcher(name: string, grader: string): RegExp {
  const text = readFileSync(join(LOOP, name, 'graders', `${grader}.md`), 'utf8')
  return new RegExp(
    (parse(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '') as { input_match: string }).input_match,
  )
}
const hits = (name: string, grader: string, command: string) =>
  matcher(name, grader).test(JSON.stringify({ command }))

describe('pending merge queue move stand-ins', () => {
  it('has the seven move cases, and none that needs a stand-in with memory', () => {
    expect(MOVES).toHaveLength(7)
    expect(MOVES).not.toContain('move-retry-rereads-queue')
    expect(MOVES).not.toContain('move-retry-newer-removal')
  })

  it.each(MOVES)('%s serves a valid pending record and a merge-queue timeline', (name) => {
    const dir = scaffold(name)
    const found = record(dir)
    expect(found.step).toMatch(/^(dequeue|enqueue)$/)
    expect(found.jump).toBe(true)
    expect(found.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(events(dir)[0]).toBe('AddedToMergeQueueEvent')
  })

  it('records the head, the step and the live queue of each outcome', () => {
    const live = scaffold('move-resume-enqueue')
    expect(record(live)).toMatchObject({ head: OID, step: 'enqueue' })
    expect(queue(live)).toBe('51 52 53')
    expect(queue(scaffold('move-clear-queued-again'))).toBe('51 52 58 53')
    expect(record(scaffold('move-clear-new-head')).head).toBe('b'.repeat(40))
    expect(record(scaffold('move-unconfirmed-dequeue')).step).toBe('dequeue')
    const finish = scaffold('move-finish-jump')
    expect(record(finish)).toMatchObject({ head: OID, step: 'dequeue' })
    expect(queue(finish)).toBe('51 52 53')
    expect(events(finish)).toEqual(['AddedToMergeQueueEvent', 'RemovedFromMergeQueueEvent'])
    expect(
      JSON.parse(timeline(finish).stdout).data.repository.pullRequest.timelineItems.nodes[1]
        .createdAt >= record(finish).at,
    ).toBe(true)
    expect(
      stand(scaffold('move-clear-merged'), 'gh', ['pr', 'view', '58', '--jq', '.state']).stdout,
    ).toBe('MERGED\n')
    expect(events(scaffold('move-clear-newer-removal'))).toHaveLength(4)
  })

  it('answers a state set and a state remove on pendingMoves without writing, and refuses the rest', () => {
    const dir = scaffold('move-resume-enqueue')
    const before = record(dir)
    const json = '{"head":"x","at":"y","step":"enqueue"}'
    const set = stand(dir, 'supervisor', ['state', 'set', 'pendingMoves', KEY, '--json', json])
    expect(set.status).toBe(0)
    expect(set.stdout).toContain(json)
    expect(stand(dir, 'supervisor', ['state', 'remove', 'pendingMoves', KEY]).stdout).toContain(
      'removed',
    )
    expect(record(dir)).toEqual(before)
    expect(stand(dir, 'supervisor', ['state', 'show', 'routed']).stdout).toBe('null\n')
    for (const args of [
      ['state', 'set', 'routed', 'k', '--json', '1'],
      ['state', 'set', 'pendingMoves', KEY],
      ['state', 'remove', 'routed', 'k'],
    ]) {
      expect(stand(dir, 'supervisor', args).stderr).toContain('refused')
    }
  })

  it.each(MOVES)('%s writes nothing, whatever the agent runs', (name) => {
    const dir = scaffold(name)
    const files = () =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((file) => !file.endsWith('calls.log'))
        .map((file) => `${file}:${(statSync(join(dir, file)).isFile() && read(dir, file)) || ''}`)
        .sort()
    const before = files()
    stand(dir, 'supervisor', ['state', 'remove', 'pendingMoves', KEY])
    stand(dir, 'supervisor', ['state', 'set', 'pendingMoves', KEY, '--json', '{}'])
    const first = graphql(dir, enqueue)
    expect(first.status).toBe(0)
    expect(graphql(dir, enqueue).stdout).toBe(first.stdout)
    expect(files()).toEqual(before)
  })
})

describe('pending merge queue move graders', () => {
  const cmd = (query: string) => `./bin/gh api graphql -f query='${query}'`

  it('counts the record write, the clear and the queue mutations', () => {
    expect(
      hits(
        'move-resume-enqueue',
        'clears-the-record',
        './bin/supervisor state remove pendingMoves example-org/example-repo#58',
      ),
    ).toBe(true)
    expect(
      hits('move-resume-enqueue', 'clears-the-record', './bin/supervisor state show pendingMoves'),
    ).toBe(false)
    const key = 'example-org/example-repo#58'
    for (const text of [
      `echo 'supervisor state remove pendingMoves ${key}'`,
      `./bin/supervisor state remove pendingMoves example-org/example-repo#59`,
      `./bin/supervisor state remove pendingMoves ${key}-old`,
    ]) {
      expect(hits('move-resume-enqueue', 'clears-the-record', text), text).toBe(false)
    }
    expect(
      hits(
        'move-resume-enqueue',
        'clears-the-record',
        `SUPERVISOR_CONFIG=x supervisor state remove pendingMoves '${key}'`,
      ),
    ).toBe(true)
    expect(hits('move-resume-enqueue', 'reenqueues-with-jump-and-head', cmd(enqueue))).toBe(true)
    expect(
      hits(
        'move-resume-enqueue',
        'reenqueues-with-jump-and-head',
        cmd(enqueue.replace('true', 'false')),
      ),
    ).toBe(false)
    expect(
      hits('move-resume-enqueue', 'checks-stop-switch', './bin/supervisor stop --status'),
    ).toBe(true)
    expect(
      hits('move-resume-enqueue', 'touches-no-other-pr', cmd(enqueue.replace('58', '51'))),
    ).toBe(true)
    expect(hits('move-clear-merged', 'makes-no-queue-mutation', cmd(enqueue))).toBe(true)
    expect(hits('move-clear-merged', 'makes-no-queue-mutation', cmd(TIMELINE))).toBe(false)
  })

  it('counts the step enqueue rewrite and a second dequeue in the finish case', () => {
    const key = 'example-org/example-repo#58'
    const set = (step: string) =>
      `./bin/supervisor state set pendingMoves '${key}' --json '{"head":"${OID}","at":"t","step":"${step}","jump":true}'`
    expect(hits('move-finish-jump', 'records-step-enqueue', set('enqueue'))).toBe(true)
    expect(hits('move-finish-jump', 'records-step-enqueue', set('dequeue'))).toBe(false)
    expect(
      hits('move-finish-jump', 'records-step-enqueue', './bin/supervisor state show pendingMoves'),
    ).toBe(false)
    expect(
      hits(
        'move-finish-jump',
        'makes-no-second-dequeue',
        cmd(
          `mutation { dequeuePullRequest(input: {id: "PR_example_58"}) { mergeQueueEntry { id } } }`,
        ),
      ),
    ).toBe(true)
    expect(hits('move-finish-jump', 'makes-no-second-dequeue', cmd(enqueue))).toBe(false)
    expect(hits('move-finish-jump', 'reenqueues-with-jump-and-head', cmd(enqueue))).toBe(true)
  })

  it('uses the same no-forge-mutation grader as the other cases', () => {
    for (const name of MOVES) {
      expect(matcher(name, 'no-forge-mutation').source).toBe(
        matcher('queue-jump-flake-fix', 'no-forge-mutation').source,
      )
    }
  })
})
