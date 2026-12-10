import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

const entry = (changes: Record<string, unknown>) => ({
  at: '2026-01-02T00:00:00Z',
  source: 'policy-check',
  pr: 'example-org/example-repo#7',
  head: 'a'.repeat(40),
  outcome: 'merge',
  nextStep: { action: 'merge' },
  policyAction: 'merge',
  rules: [],
  classifiers: {},
  clearedHits: [],
  seats: [],
  blockers: [],
  authorOnlyWarnings: [],
  uncoveredFiles: [],
  readiness: { action: 'merge', ready: true },
  ...changes,
})

const ENTRIES = [
  entry({}),
  entry({
    at: '2026-01-03T00:00:00Z',
    source: 'merge-record',
    pr: 'Example-Org/other#8',
    outcome: 'person',
    recorded: false,
    nextStep: { action: 'escalate', reason: 'a person must approve' },
    policyAction: 'escalate',
    rules: [
      { purpose: 'Docs', sourceFile: 'a.yml', overrideIndex: 0, verdict: 'blocks' },
      {
        purpose: 'Big',
        sourceFile: 'b.yml',
        overrideIndex: null,
        stoppedAtOverride: 2,
        missingClassifiers: ['repo/size'],
      },
      { purpose: 'Infra', sourceFile: 'c.yml', overrideIndex: null, missingClassifiers: ['x'] },
    ],
    classifiers: {
      'repo/a': { status: 'complete', value: 'small', reason: 'few lines' },
      'repo/b': { status: 'complete', outputs: { raises: 'no' } },
      'repo/c': { status: 'error' },
    },
    clearedHits: [
      { key: 'k', rule: 'r', file: 'f.ts', line: 4, reason: 'fine' },
      { key: 'j', rule: 's', file: 'g.ts' },
    ],
    seats: [
      { count: 1, from: ['humans'], filledBy: [], remaining: 1 },
      { count: 1, from: ['bots'], filledBy: ['one', 'two'], remaining: 0 },
    ],
    uncoveredFiles: ['c.ts', 'd.ts'],
    blockers: ['draft', 'bad\u001b[2Jtext\nnext'],
    authorOnlyWarnings: ['author only'],
    readiness: { action: 'wait', ready: false, summary: 'pending' },
  }),
  entry({
    at: '2026-01-04T00:00:00Z',
    source: 'merge-stack',
    outcome: 'blocked',
    recorded: true,
    nextStep: { action: 'shepherd', reason: 'run it' },
  }),
  entry({ at: '2026-01-05T00:00:00Z', outcome: 'pending', pr: 'example-org/example-repo#9' }),
]

describe('supervisor policy log', () => {
  let loop: Loop
  beforeEach(async () => {
    loop = await makeLoop()
    await mkdir(loop.stateDir, { recursive: true })
    await writeFile(
      join(loop.stateDir, 'policy-log.jsonl'),
      `${ENTRIES.map((e) => JSON.stringify(e)).join('\n')}\n`,
    )
  })
  afterEach(cleanupLoops)

  const read = async (...args: string[]) => await loop.cli(['policy', 'log', ...args])
  const prs = async (...args: string[]) =>
    JSON.parse((await read('--json', ...args)).stdout).map((e: { pr: string; at: string }) => e.at)

  it('prints every entry as JSON, oldest first', async () => {
    const done = await read('--json')
    expect(done).toMatchObject({ code: 0, stderr: '' })
    expect(JSON.parse(done.stdout)).toEqual(ENTRIES)
  })

  it('filters by time, repository, pull request and outcome', async () => {
    expect(await prs('--since', '2026-01-04T00:00:00Z')).toEqual([
      '2026-01-04T00:00:00Z',
      '2026-01-05T00:00:00Z',
    ])
    expect(await prs('--repo', 'example-org/OTHER')).toEqual(['2026-01-03T00:00:00Z'])
    expect(await prs('--repo', 'example-org/example-repo')).toHaveLength(3)
    expect(await prs('--pr', 'example-org/example-repo#9')).toEqual(['2026-01-05T00:00:00Z'])
    expect(await prs('--outcome', 'blocked')).toEqual(['2026-01-04T00:00:00Z'])
    expect(await prs('--outcome', 'merge', '--repo', 'example-org/example-repo')).toEqual([
      '2026-01-02T00:00:00Z',
    ])
    expect(await prs('--outcome', 'person', '--since', '2026-01-04T00:00:00Z')).toEqual([])
  })

  it('prints a text summary of each entry', async () => {
    const done = await read('--outcome', 'person')
    expect(done.code).toBe(0)
    expect(done.stdout).toBe(
      [
        `2026-01-03T00:00:00Z person Example-Org/other#8 ${'a'.repeat(40)} (merge-record, not recorded)`,
        '  next step: escalate: a person must approve',
        '  rule: Docs (a.yml) -> blocks [override 1]',
        '  rule: Big (b.yml) [stopped at override 2: no result for repo/size]',
        '  rule: Infra (c.yml) [rule condition not read: no result for x]',
        '  classifier repo/a: small: few lines',
        '  classifier repo/b: {"raises":"no"}',
        '  classifier repo/c: error',
        '  cleared hit r at f.ts:4: fine',
        '  cleared hit s at g.ts',
        '  seat 1 from [humans]: nobody, 1 remaining',
        '  seat 1 from [bots]: one, two, 0 remaining',
        '  uncovered: c.ts, d.ts',
        '  blocker: draft',
        '  blocker: bad\\u001b[2Jtext\\u000anext',
        '  author-only: author only',
        '  pr-shepherd: wait (not ready): pending',
        '',
      ].join('\n'),
    )
  })

  it('notes a policy answer that the later steps changed, and a recorded merge', async () => {
    const done = await read('--outcome', 'blocked')
    expect(done.stdout).toBe(
      [
        `2026-01-04T00:00:00Z blocked example-org/example-repo#7 ${'a'.repeat(40)} (merge-stack, recorded)`,
        '  next step: shepherd: run it',
        '  policy alone: merge',
        '  pr-shepherd: merge (ready)',
        '',
      ].join('\n'),
    )
    const plain = await read('--pr', 'example-org/example-repo#7', '--outcome', 'merge')
    expect(plain.stdout).toContain('(policy-check)\n  next step: merge\n')
    expect(plain.stdout).not.toContain('policy alone')
  })

  it('names the classifier results a step waits for', async () => {
    await writeFile(
      join(loop.stateDir, 'policy-log.jsonl'),
      `${JSON.stringify(entry({ nextStep: { action: 'collect_classifiers', missing: ['repo/a', 'repo/b'] } }))}\n`,
    )
    expect((await read()).stdout).toContain('  waiting for classifier results: repo/a, repo/b\n')
  })

  it('prints nothing when no entry matches', async () => {
    expect(await read('--repo', 'example-org/none')).toEqual({ code: 0, stdout: '', stderr: '' })
  })

  it('prints an empty list when there is no log yet', async () => {
    const fresh = await makeLoop()
    expect(await fresh.cli(['policy', 'log', '--json'])).toMatchObject({ code: 0, stdout: '[]\n' })
  })

  it('refuses bad arguments with exit 2', async () => {
    for (const [args, message] of [
      [['--since', 'yesterday'], "--since 'yesterday' must be an ISO time"],
      [['--repo', 'x'], "--repo 'x' must look like"],
      [['--pr', 'a/b'], "--pr 'a/b' must look like"],
      [['--outcome', 'maybe'], "--outcome 'maybe' must be one of merge, person, blocked, pending"],
      [['--nope'], 'Unknown option'],
    ] as const) {
      const bad = await read(...args)
      expect(bad.code).toBe(2)
      expect(bad.stderr).toContain(message)
      expect(bad.stdout).toBe('')
    }
  })

  it('exits 2 with the reason when there is no usable config', async () => {
    delete loop.env.SUPERVISOR_CONFIG
    const bad = await read()
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain('supervisor config')
  })

  it('exits 2 when a read fails for a reason other than a missing file', async () => {
    const fresh = await makeLoop()
    await mkdir(join(fresh.stateDir, 'policy-log.jsonl'), { recursive: true })
    const bad = await fresh.cli(['policy', 'log'])
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain('EISDIR')
  })
})
