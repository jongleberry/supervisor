import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { scanDiffDetailed } from '../src/diffcheck/index.js'
import { classifyGh, policy, tempDir } from './helpers/classify.js'
import { diffOf } from './helpers/diff.js'
import { writePolicyConfig } from './helpers/mcp.js'
import { check, fakeGh, fixture, HEAD, policyDir, REPO } from './helpers/pull.js'

const FIXTURE = 'crates/app/legacy/pg/helper.ts'
const LOCK = 'lock or isolation level'
const LINES = ['+  SELECT 1 FROM t FOR UPDATE']
const DIFF = diffOf({ path: FIXTURE, lines: LINES }, { path: 'src/db.ts', lines: LINES })
const EXCLUSIONS = [{ repo: REPO.toUpperCase(), rule: LOCK, paths: ['legacy/**'] }]

let temp: string
let config: string
let other: string
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-exclusions-'))
  const policy = policyDir('pull-facts')
  config = await writePolicyConfig(temp, 'a.json', { policy, alwaysHumanExclusions: EXCLUSIONS })
  other = await writePolicyConfig(temp, 'b.json', {
    policy,
    alwaysHumanExclusions: [{ repo: 'someone/else', rule: LOCK, paths: ['**'] }],
  })
})
afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('mergeAuthority.alwaysHumanExclusions in policy check', () => {
  it('drops the covered hit from the blockers and lists it as excluded', async () => {
    const { stdout, stderr } = await check(fixture({ diff: DIFF }), ['--json'], {
      SUPERVISOR_CONFIG: config,
    })
    expect(stderr).toBe('')
    const result = JSON.parse(stdout)
    expect(result.blockers).toEqual([
      `always-human: ${LOCK}: src/db.ts:1: +SELECT 1 FROM t FOR UPDATE`,
    ])
    expect(result.excludedHits).toEqual([
      `always-human: ${LOCK}: ${FIXTURE}:1: +SELECT 1 FROM t FOR UPDATE`,
    ])
  })

  it('prints the excluded hit in the text report, and no blocker when all are covered', async () => {
    const diff = diffOf({ path: FIXTURE, lines: LINES })
    const { stdout } = await check(fixture({ diff }), [], { SUPERVISOR_CONFIG: config })
    expect(stdout).toContain(
      `Excluded by mergeAuthority.alwaysHumanExclusions: always-human: ${LOCK}: ${FIXTURE}:1`,
    )
    expect(stdout).not.toContain('Blocker:')
  })

  it('still blocks when the entry names another repository', async () => {
    const { stdout } = await check(fixture({ diff: DIFF }), ['--json'], {
      SUPERVISOR_CONFIG: other,
    })
    const result = JSON.parse(stdout)
    expect(result.blockers).toHaveLength(2)
    expect(result.excludedHits).toEqual([])
  })
})

describe('mergeAuthority.alwaysHumanExclusions in diff-check', () => {
  async function run(args: string[], env: Record<string, string | undefined>) {
    const out: string[] = []
    const { run: gh } = fakeGh(fixture({ diff: DIFF }))
    const code = await runCli(['diff-check', ...args], {
      env,
      stdout: (text) => out.push(text),
      stderr: () => {},
      startMcp: async () => undefined,
      runProcess: gh,
      shepherdStatus: async () => ({ action: 'merge', headSha: HEAD }),
      now: () => new Date(0),
    })
    return { code, stdout: out.join('') }
  }

  it('lists excluded hits apart from the hits that block', async () => {
    const env = { SUPERVISOR_CONFIG: config }
    const text = await run([REPO, '7'], env)
    expect(text.code).toBe(1)
    expect(text.stdout.split('\n').filter(Boolean)).toEqual([
      `always-human: ${LOCK}: src/db.ts:1: +SELECT 1 FROM t FOR UPDATE [escalate]`,
      `excluded by mergeAuthority.alwaysHumanExclusions: always-human: ${LOCK}: ${FIXTURE}:1: +SELECT 1 FROM t FOR UPDATE`,
    ])
    const json = JSON.parse((await run([REPO, '7', '--json'], env)).stdout)
    expect(json.hits).toHaveLength(1)
    expect(json.excluded).toHaveLength(1)
  })

  it('does not read the config for --check tradeoff, so a broken one cannot stop the scan', async () => {
    const result = await run([REPO, '7', '--check', 'tradeoff'], {
      SUPERVISOR_CONFIG: join(temp, 'missing.json'),
    })
    expect(result).toEqual({ code: 0, stdout: 'No hits.\n' })
  })
})

describe('exclusions keep classify-prepare and policy check in step', () => {
  const diff = diffOf(
    { path: FIXTURE, lines: LINES },
    { path: 'vitest.config.ts', lines: ['+  testTimeout: 5000,'], start: 2 },
  )
  const prepare = ['classify-prepare', REPO, '7', '--dir', policyDir('classify-single')]
  const keysOf = (stdout: string): string[] =>
    JSON.parse(stdout)
      .classifiers.map((entry: { key?: string }) => entry.key)
      .filter(Boolean)

  it('asks each question under the key the policy check expects', async () => {
    const env = { SUPERVISOR_CONFIG: config }
    const { stdout } = await check(fixture({ diff }), ['--json'], env)
    const checked = JSON.parse(stdout)
    expect(checked.blockers).toEqual([])
    expect(checked.uncertainHits).not.toEqual([])

    const gh = classifyGh({ diff })
    const prepared = await policy([...prepare, '--out', await tempDir()], gh.run, env)
    expect(prepared.stderr).toBe('')
    expect(keysOf(prepared.stdout)).toEqual(
      checked.uncertainHits.map(({ key }: { key: string }) => key),
    )

    // Without the exclusion the lock hit blocks, so no question is asked at all.
    const bare = await policy([...prepare, '--out', await tempDir()], gh.run)
    expect(keysOf(bare.stdout)).toEqual([])
  })
})

describe('exclusions and renames', () => {
  const move = (from: string, to: string) =>
    diffOf({
      path: to,
      from,
      status: 'renamed',
      lines: ['-  SELECT 1 FROM t FOR UPDATE', '+  SELECT 1'],
    })
  const scope = { repository: REPO, exclusions: EXCLUSIONS }
  const scan = (from: string, to: string) => scanDiffDetailed(move(from, to), undefined, scope)

  it('does not exclude a lock removed from a source file moved into a fixture', () => {
    const { hits, excluded } = scan('src/queries.sql', 'legacy/queries.sql')
    expect(excluded).toEqual([])
    expect(hits.map((hit) => hit.rule)).toEqual([LOCK])
  })

  it('keeps escalating a lock removed from a fixture moved out of it', () => {
    const { hits, excluded } = scan('legacy/queries.sql', 'src/queries.sql')
    expect(excluded).toEqual([])
    expect(hits.map((hit) => hit.rule)).toEqual([LOCK])
  })

  it('excludes a lock removed from a fixture moved within the excluded area', () => {
    const { hits, excluded } = scan('legacy/a.sql', 'legacy/b/a.sql')
    expect(hits).toEqual([])
    expect(excluded).toHaveLength(1)
  })
})
