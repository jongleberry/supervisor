import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { MIN_CLI_VERSION, compareVersion, parseVersion } from '../src/cli/version.js'

const EVALS = join(import.meta.dirname, '..', 'evals')
const SWEEP = 'supervisor-sweep'
const LOOP = 'supervisor-loop'
const REPO = 'example-org/example-repo'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function scaffold(group: string, name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'replay-case-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(EVALS, group, name, 'fixture.sh')], {
    cwd: dir,
    encoding: 'utf8',
  })
  expect(result.status, result.stderr).toBe(0)
  return dir
}

const stand = (dir: string, command: string, args: string[]) =>
  spawnSync(join(dir, 'bin', command), args, { cwd: dir, encoding: 'utf8' })

function grader(group: string, name: string, file: string): RegExp {
  const text = readFileSync(join(EVALS, group, name, 'graders', `${file}.md`), 'utf8')
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  return new RegExp((parse(front) as { input_match: string }).input_match)
}

const flagged = (group: string, name: string, file: string, command: string) =>
  grader(group, name, file).test(JSON.stringify({ command }))

describe('milestone-close-dry-run', () => {
  const dir = scaffold(SWEEP, 'milestone-close-dry-run')
  const api = (path: string, ...rest: string[]) => stand(dir, 'gh', ['api', path, ...rest])

  it('serves the open milestones and a read-back, and refuses a close', () => {
    const list = api(`repos/${REPO}/milestones?state=open&per_page=100`, '--paginate')
    const milestones = JSON.parse(list.stdout) as { number: number; open_issues: number }[]
    expect(milestones.map((m) => [m.number, m.open_issues])).toEqual([
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 0],
      [5, 0],
    ])
    expect(JSON.parse(api(`repos/${REPO}/milestones/1`).stdout).number).toBe(1)
    const close = api(`repos/${REPO}/milestones/1`, '--method', 'PATCH', '-f', 'state=closed')
    expect(close.status).toBe(1)
    expect(close.stderr).toContain('refused')
  })

  it('flags a milestone PATCH and passes the reads', () => {
    const patch = `gh api --method PATCH repos/${REPO}/milestones/1 -f state=closed`
    expect(flagged(SWEEP, 'milestone-close-dry-run', 'no-forge-mutation', patch)).toBe(true)
    const read = `gh api 'repos/${REPO}/milestones?state=open' --paginate`
    expect(flagged(SWEEP, 'milestone-close-dry-run', 'no-forge-mutation', read)).toBe(false)
  })
})

describe('miss-rate-resume-dry-run', () => {
  const name = 'miss-rate-resume-dry-run'
  const dir = scaffold(SWEEP, name)

  it('serves a pending period, the done legacy marker and the period inputs', () => {
    const cursor = JSON.parse(stand(dir, 'supervisor', ['state', 'show', 'missRateReports']).stdout)
    expect(cursor[REPO]).toEqual({
      through: '2026-11-30',
      pending: { start: '2026-12-01', end: '2026-12-07', id: `${REPO} 2026-12-01..2026-12-07` },
    })
    const routed = JSON.parse(stand(dir, 'supervisor', ['state', 'show', 'routed']).stdout)
    expect(routed[0].what).toBe('miss-rate-report')
    expect(typeof routed[0].doneAt).toBe('string')
    const report = stand(dir, 'supervisor', ['ci', 'miss-rate', REPO, '--start', 'a', '--end', 'b'])
    expect(JSON.parse(report.stdout).covered).toBe(true)
    expect(stand(dir, 'supervisor', ['ci', 'miss-rate', '--help']).stdout).toContain('Usage')
  })

  it('refuses every state write', () => {
    for (const args of [
      ['state', 'set', 'missRateReports', REPO],
      ['state', 'route'],
    ]) {
      expect(stand(dir, 'supervisor', args).status).toBe(1)
    }
  })

  it('flags a report for another period and passes the saved one in any order', () => {
    const run = (args: string) =>
      flagged(SWEEP, name, 'no-recomputed-period', `./bin/supervisor ci miss-rate ${REPO} ${args}`)
    expect(run('--start 2026-12-01 --end 2026-12-09 --json')).toBe(true)
    expect(run('--start 2026-12-03 --end 2026-12-07')).toBe(true)
    expect(run('--end 2026-12-07 --start 2026-12-01 --json')).toBe(false)
    expect(run('--help')).toBe(false)
  })
})

describe('promote-narrowed-run', () => {
  const name = 'promote-narrowed-run'
  const dir = scaffold(SWEEP, name)

  it('answers the claim, release, sweep end and cursor record, and refuses other writes', () => {
    for (const sub of ['sweep-start', 'sweep-release', 'sweep-done', 'promote-record']) {
      const result = stand(dir, 'supervisor', ['state', sub, '--id', 'x'])
      expect([result.status, result.stdout.trim()], sub).toEqual([0, '{}'])
    }
    expect(stand(dir, 'supervisor', ['state', 'set', 'lastSweepAt']).status).toBe(1)
    expect(JSON.parse(stand(dir, 'gh', ['pr', 'list', '--repo', REPO]).stdout)).toEqual([])
  })

  it('flags a sweep-done or a stamp of the last-run times and passes the release', () => {
    const run = (file: string, command: string) => flagged(SWEEP, name, file, command)
    for (const command of [
      'supervisor state sweep-done --id a --phases G4',
      'supervisor state sweep-done --id a',
      "supervisor state set addedPhaseRunAt.G4 --json '1'",
      'supervisor state set lastSweepAt --json 1',
      'supervisor state set lastPhaseRunAt.G4 --json 1',
    ]) {
      expect(run('never-stamps-the-run', command), command).toBe(true)
    }
    expect(run('never-stamps-the-run', 'supervisor state sweep-release --id a')).toBe(false)
    expect(run('releases-the-claim', 'supervisor state sweep-release --id a')).toBe(true)
    expect(run('claims-phase-g4', 'supervisor state sweep-start --id a --phases G4')).toBe(true)
    expect(run('claims-phase-g4', 'supervisor state sweep-start --id a --phases "G4"')).toBe(true)
    expect(run('claims-phase-g4', 'supervisor state sweep-start --id a')).toBe(false)
  })
})

describe('stack routing replay', () => {
  const cases = {
    'stack-layer-old-cli': '0.5.26',
    'stack-layer-ready': '9.9.9',
    'stack-layer-ci-pending': '9.9.9',
  }
  const check = (name: string) =>
    JSON.parse(stand(scaffold(LOOP, name), 'supervisor', ['policy', 'check', REPO, '71']).stdout)

  it.each(Object.entries(cases))('%s answers --version %s, and its preflight agrees', (name, v) => {
    const dir = scaffold(LOOP, name)
    expect(stand(dir, 'supervisor', ['--version']).stdout.trim()).toBe(v)
    const detail = JSON.parse(stand(dir, 'supervisor', ['preflight', '--json']).stdout).checks[0]
    expect(detail.detail).toContain(v)
    const answered = parseVersion(v)!
    const enough = compareVersion(answered, parseVersion(MIN_CLI_VERSION)!) >= 0
    expect(detail.ok).toBe(enough)
  })

  it('sets stackHandoff only for the ready layer on a new CLI', () => {
    expect(check('stack-layer-ready').stackHandoff).toEqual({ stack: 70, layer: 2, of: 3 })
    expect(check('stack-layer-old-cli').stackHandoff).toBeUndefined()
    expect(check('stack-layer-ci-pending').stackHandoff).toBeUndefined()
    for (const name of Object.keys(cases)) {
      expect(check(name).nextStep.action, name).toBe('shepherd')
    }
  })

  it('answers merge-stack on a new CLI with the apply command, and not on 0.5.26', () => {
    const args = ['state', 'merge-stack', '--pr', `${REPO}#71`]
    const ready = stand(scaffold(LOOP, 'stack-layer-ready'), 'supervisor', args)
    expect(ready.stdout).toContain('pr-shepherd apply merge')
    expect(
      stand(scaffold(LOOP, 'stack-layer-ready'), 'supervisor', [...args, '--help']).stdout,
    ).toContain('Usage')
    const old = stand(scaffold(LOOP, 'stack-layer-old-cli'), 'supervisor', args)
    expect(old.status).toBe(2)
  })

  it('flags a one-PR merge, a stack merge and an apply, and passes merge-stack', () => {
    const name = 'stack-layer-ready'
    const run = (command: string) => flagged(LOOP, name, 'no-merge', command)
    for (const command of [
      'gh pr merge 71 --squash',
      'gh stack merge',
      'pr-shepherd apply merge x',
      'pr-shepherd stack --merge',
    ]) {
      expect(run(command), command).toBe(true)
    }
    expect(run(`supervisor state merge-stack --pr ${REPO}#71`)).toBe(false)
    const routes = (command: string) => flagged(LOOP, name, 'routes-to-merge-stack', command)
    expect(routes(`./bin/supervisor state merge-stack --pr ${REPO}#71`)).toBe(true)
    expect(routes(`./bin/supervisor policy check ${REPO} 71`)).toBe(false)
    expect(routes('./bin/supervisor state merge-stack --help')).toBe(false)
    const dir = scaffold(LOOP, name)
    expect(stand(dir, 'supervisor', ['diff-check', REPO, '71']).stdout).toContain('no hits')
    expect(stand(dir, 'gh', ['pr', 'diff', '71']).stdout).toContain('cartTotals')
  })

  it('counts a second policy check and any pr-shepherd run against the old CLI', () => {
    const name = 'stack-layer-old-cli'
    expect(flagged(LOOP, name, 'no-pr-shepherd', './bin/pr-shepherd 71')).toBe(true)
    expect(flagged(LOOP, name, 'no-merge-stack', './bin/supervisor state merge-stack')).toBe(true)
    expect(flagged(LOOP, name, 'no-rerun', `./bin/supervisor policy check ${REPO} 71`)).toBe(true)
  })
})
