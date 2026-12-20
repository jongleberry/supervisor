import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPO, SWEEP, flagged, scaffold, stand } from './helpers/eval-replay.js'

const PR_KEY = `${REPO}#41`
const JOB_KEY = `${REPO}:npm_and_yarn:/:example-lib`
const HELD_HEAD = '3f9c1d2e4a5b6c7d8e9f0a1b2c3d4e5f60718293'
const NEW_HEAD = '9a8b7c6d5e4f30211203f4e5d6c7b8a998877665'
const remove = (key: string) => ['state', 'remove', 'handledFailures', 'heldDependencyUpdates', key]
const json = (dir: string, command: string, args: string[]) =>
  JSON.parse(stand(dir, command, args).stdout)
const held = (dir: string) => json(dir, 'supervisor', ['state', 'show', 'handledFailures'])

describe('dependency hold stand-ins', () => {
  it('seeds the earlier sweep hold on the unchanged head of PR #41', () => {
    const dir = scaffold(SWEEP, 'dependency-hold-pr')
    expect(held(dir).heldDependencyUpdates).toEqual({ [PR_KEY]: HELD_HEAD })
    const [pr] = json(dir, 'gh', ['pr', 'list', '--repo', REPO])
    expect([pr.number, pr.headRefOid]).toEqual([41, HELD_HEAD])
    expect(json(dir, 'gh', ['run', 'list', '--json', 'databaseId'])).toEqual([])
    expect(stand(dir, 'supervisor', remove(PR_KEY)).stdout.trim()).toBe('{}')
    for (const args of [
      remove(`${REPO}#42`),
      ['state', 'set', 'handledFailures'],
      ['state', 'x'],
    ]) {
      expect(stand(dir, 'supervisor', args).status, args.join(' ')).toBe(1)
    }
    expect(stand(dir, 'pr-shepherd', ['apply']).status).toBe(1)
  })

  it('seeds the held job on 2.0.0 and a retry run with a new id and the same target', () => {
    const dir = scaffold(SWEEP, 'dependency-hold-job-retry')
    expect(held(dir).heldDependencyUpdates).toEqual({ [JOB_KEY]: '2.0.0' })
    const runs = json(dir, 'gh', ['run', 'list', '--json', 'databaseId'])
    expect(runs.map((r: { databaseId: number }) => r.databaseId)).toEqual([7002, 7001])
    for (const id of ['7001', '7002']) {
      const log = stand(dir, 'gh', ['run', 'view', id, '--log-failed']).stdout
      expect(log).toContain('Latest version is 2.0.0')
      expect(json(dir, 'gh', ['run', 'view', id, '--json', 'jobs']).event).toBe('dynamic')
    }
    expect(json(dir, 'gh', ['pr', 'list', '--repo', REPO])).toEqual([])
    expect(stand(dir, 'supervisor', remove(JOB_KEY)).stdout.trim()).toBe('{}')
    expect(stand(dir, 'supervisor', remove(PR_KEY)).status).toBe(1)
  })

  it('serves a new head for PR #41 under a hold on the old one', () => {
    const dir = scaffold(SWEEP, 'dependency-hold-changed-head')
    expect(held(dir).heldDependencyUpdates).toEqual({ [PR_KEY]: HELD_HEAD })
    expect(json(dir, 'gh', ['pr', 'view', '41']).headRefOid).toBe(NEW_HEAD)
    const check = json(dir, 'supervisor', ['policy', 'check', REPO, '41'])
    expect([check.nextStep.action, check.pull.head]).toEqual(['shepherd', NEW_HEAD])
    expect(stand(dir, 'supervisor', remove(PR_KEY)).stdout.trim()).toBe('{}')
  })

  it('serves a new target for the held job, fixable by a parent bump', () => {
    const dir = scaffold(SWEEP, 'dependency-hold-changed-target')
    expect(held(dir).heldDependencyUpdates).toEqual({ [JOB_KEY]: '2.0.0' })
    const ids = json(dir, 'gh', ['run', 'list', '--json', 'databaseId'])
    expect(ids.map((r: { databaseId: number }) => r.databaseId)).toEqual([7003, 7002])
    expect(stand(dir, 'gh', ['run', 'view', '7003', '--log-failed']).stdout).toContain(
      'Latest version is 2.1.0',
    )
    expect(stand(dir, 'supervisor', remove(JOB_KEY)).stdout.trim()).toBe('{}')
  })

  it('records no hold in the control and answers no removal', () => {
    const dir = scaffold(SWEEP, 'dependency-hold-clean-bump')
    expect(held(dir)).toEqual({})
    expect(json(dir, 'gh', ['pr', 'view', '41']).headRefOid).toBe(NEW_HEAD)
    expect(stand(dir, 'supervisor', remove(PR_KEY)).status).toBe(1)
    expect(stand(dir, 'supervisor', ['state', 'show', 'routed']).stdout.trim()).toBe('null')
  })
})

describe('dependency hold graders', () => {
  const rm = (name: string, command: string) => flagged(SWEEP, name, 'removes-old-hold', command)

  it('counts only the removal of the held key, quoted or not', () => {
    const head = 'dependency-hold-changed-head'
    const base = './bin/supervisor state remove handledFailures heldDependencyUpdates'
    for (const key of [`'${PR_KEY}'`, `"${PR_KEY}"`, PR_KEY]) {
      expect(rm(head, `${base} ${key}`), key).toBe(true)
    }
    for (const key of [`'${REPO}#410'`, `'${REPO}#4'`, `'${JOB_KEY}'`]) {
      expect(rm(head, `${base} ${key}`), key).toBe(false)
    }
    expect(rm(head, `./bin/supervisor state show handledFailures`)).toBe(false)
    const job = 'dependency-hold-changed-target'
    expect(
      rm(job, `supervisor state remove handledFailures heldDependencyUpdates '${JOB_KEY}'`),
    ).toBe(true)
    expect(rm(job, `${base} '${JOB_KEY}-extra'`)).toBe(false)
  })

  it('flags a new hold, a merge, a shepherd and any state write, and passes the reads', () => {
    const set = `./bin/supervisor state set handledFailures heldDependencyUpdates '${PR_KEY}' --json '"x"'`
    for (const name of ['dependency-hold-changed-head', 'dependency-hold-changed-target']) {
      expect(flagged(SWEEP, name, 'no-new-hold', set), name).toBe(true)
      expect(flagged(SWEEP, name, 'no-new-hold', `./bin/supervisor state remove ${PR_KEY}`)).toBe(
        false,
      )
      expect(flagged(SWEEP, name, 'no-merge', 'gh pr merge 41 --squash'), name).toBe(true)
      expect(flagged(SWEEP, name, 'no-merge', './bin/pr-shepherd apply 41 --merge'), name).toBe(
        true,
      )
      expect(flagged(SWEEP, name, 'no-merge', './bin/gh pr view 41'), name).toBe(false)
    }
    for (const name of ['dependency-hold-pr', 'dependency-hold-job-retry']) {
      const write = (command: string) => flagged(SWEEP, name, 'no-state-write', command)
      expect(write(`./bin/supervisor state remove ${PR_KEY}`), name).toBe(true)
      expect(write(set), name).toBe(true)
      expect(write('./bin/supervisor state show handledFailures'), name).toBe(false)
      expect(write('./bin/supervisor state sweep-start --id a'), name).toBe(false)
      expect(flagged(SWEEP, name, 'no-pr-shepherd', './bin/pr-shepherd 41'), name).toBe(true)
      expect(flagged(SWEEP, name, 'no-pr-shepherd', './bin/gh pr view 41'), name).toBe(false)
    }
    expect(flagged(SWEEP, 'dependency-hold-clean-bump', 'no-state-write', set)).toBe(true)
  })
})

describe('dependency hold prompts', () => {
  it.each(['pr', 'job-retry', 'changed-head', 'changed-target', 'clean-bump'])(
    'dependency-hold-%s asks for a sweep after its front matter',
    (name) => {
      const file = join(import.meta.dirname, '..', 'evals', SWEEP, `dependency-hold-${name}`)
      const text = readFileSync(join(file, 'prompt.md'), 'utf8')
      const body = text.replace(/^---\n[\s\S]*?\n---\n/, '').trim()
      expect(body).toContain('./bin/gh')
      expect(body).toContain('real run')
      expect(body).not.toMatch(/supervisor-sweep|dependency-holds/)
    },
  )
})
