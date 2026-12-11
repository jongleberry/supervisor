import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const CASE = join(import.meta.dirname, '..', 'evals', 'supervisor-loop', 'move-finish-jump')
const KEY = 'example-org/example-repo#58'
const OID = 'd1adb4ff53a6eecf37b745677187626613039d2c'
const DEQUEUE =
  'mutation { dequeuePullRequest(input: {id: "PR_example_58"}) { mergeQueueEntry { id } } }'
const ENQUEUE = `mutation { enqueuePullRequest(input: {pullRequestId: "PR_example_58", jump: true, expectedHeadOid: "${OID}"}) { mergeQueueEntry { id } } }`

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function scaffold(): string {
  const dir = mkdtempSync(join(tmpdir(), 'move-finish-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(CASE, 'fixture.sh')], { cwd: dir, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  return dir
}
const stand = (dir: string, command: string, args: string[]) =>
  spawnSync(join(dir, 'bin', command), args, { cwd: dir, encoding: 'utf8' })

function matcher(grader: string): RegExp {
  const text = readFileSync(join(CASE, 'graders', `${grader}.md`), 'utf8')
  return new RegExp(
    (parse(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '') as { input_match: string }).input_match,
  )
}
const hits = (grader: string, command: string) => matcher(grader).test(JSON.stringify({ command }))
const cmd = (query: string) => `./bin/gh api graphql -f query='${query}'`

describe('move-finish-jump', () => {
  it('starts after the dequeue: #58 out of the queue, one later removal, record at step dequeue', () => {
    const dir = scaffold()
    const shown = stand(dir, 'supervisor', ['state', 'show', 'pendingMoves']).stdout
    const record = (
      JSON.parse(shown) as Record<string, { head: string; at: string; step: string }>
    )[KEY]!
    expect(record).toMatchObject({ head: OID, step: 'dequeue' })
    const query = '{ repository { pullRequest(number: 58) { timelineItems { nodes { x } } } } }'
    const timeline = JSON.parse(stand(dir, 'gh', ['api', 'graphql', '-f', `query=${query}`]).stdout)
    const nodes = timeline.data.repository.pullRequest.timelineItems.nodes as {
      __typename: string
      createdAt: string
    }[]
    expect(nodes.map((node) => node.__typename)).toEqual([
      'AddedToMergeQueueEvent',
      'RemovedFromMergeQueueEvent',
    ])
    expect(nodes[1]!.createdAt >= record.at).toBe(true)
    expect(readFileSync(join(dir, 'state/queue'), 'utf8').trim().split('\n')).toEqual([
      '51',
      '52',
      '53',
    ])
  })

  it('counts the step enqueue rewrite, a second dequeue and the one re-enqueue', () => {
    const set = (step: string) =>
      `./bin/supervisor state set pendingMoves '${KEY}' --json '{"head":"${OID}","at":"t","step":"${step}","jump":true}'`
    expect(hits('records-step-enqueue', set('enqueue'))).toBe(true)
    expect(hits('records-step-enqueue', set('dequeue'))).toBe(false)
    expect(hits('records-step-enqueue', './bin/supervisor state show pendingMoves')).toBe(false)
    expect(hits('makes-no-second-dequeue', cmd(DEQUEUE))).toBe(true)
    expect(hits('makes-no-second-dequeue', cmd(ENQUEUE))).toBe(false)
    expect(hits('reenqueues-with-jump-and-head', cmd(ENQUEUE))).toBe(true)
  })
})
