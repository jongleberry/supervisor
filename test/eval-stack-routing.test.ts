import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { MIN_CLI_VERSION, compareVersion, parseVersion } from '../src/cli/version.js'

const EVALS = join(import.meta.dirname, '..', 'evals')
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
