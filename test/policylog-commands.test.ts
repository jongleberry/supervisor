import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, type Loop } from './helpers/loop.js'
import { PR, policyLoop, record, docs } from './helpers/merge-record.js'
import { fakeGh, file, fixture, HEAD } from './helpers/pull.js'

const REPO = 'example-org/example-repo'

async function entries(loop: Loop): Promise<Array<Record<string, any>>> {
  const text = await readFile(join(loop.stateDir, 'policy-log.jsonl'), 'utf8')
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

async function check(loop: Loop, gh = fixture(), args: string[] = []) {
  return await loop.cli(['policy', 'check', REPO, '7', ...args], fakeGh(gh).run, undefined, {
    shepherdStatus: async () => gh.shepherd as never,
  })
}

describe('policy decision log written by commands', () => {
  afterEach(cleanupLoops)

  it('logs a policy check of a pull request with its rules, seats and next step', async () => {
    const loop = await policyLoop()
    const done = await check(loop, fixture(), ['--json'])
    expect(done.code).toBe(0)
    const [entry, ...rest] = (await entries(loop)) as [Record<string, any>]
    expect(rest).toEqual([])
    expect(entry).toMatchObject({
      source: 'policy-check',
      pr: PR,
      head: HEAD,
      outcome: 'merge',
      nextStep: { action: 'merge' },
      rules: [{ purpose: expect.stringContaining('Source changes'), overrideIndex: null }],
      blockers: [],
      readiness: { action: 'merge', ready: true },
    })
    expect(entry).not.toHaveProperty('recorded')
  })

  it('logs a check that goes to a person, and keeps the exit code', async () => {
    const loop = await policyLoop()
    const done = await check(loop, fixture({ files: [file('README.md')] }))
    expect(done.code).toBe(1)
    const [entry] = (await entries(loop)) as [Record<string, any>]
    expect(entry).toMatchObject({ outcome: 'person', nextStep: { action: 'escalate' } })
    expect(entry.nextStep.reason).toBeTruthy()
  })

  it('logs a blocker as blocked', async () => {
    const loop = await policyLoop()
    await check(loop, fixture({ pull: { draft: true } }))
    const [entry] = (await entries(loop)) as [Record<string, any>]
    expect(entry.outcome).toBe('blocked')
    expect(entry.blockers[0]).toContain('draft')
  })

  it('logs a check of a closed pull request as closed, with its blocker', async () => {
    const loop = await policyLoop()
    await check(loop, fixture({ pull: { state: 'closed', draft: true } }))
    const [entry] = (await entries(loop)) as [Record<string, any>]
    expect(entry.outcome).toBe('closed')
    expect(entry.blockers[0]).toBe('The pull request is not open')
    const shown = await loop.cli(['policy', 'log', '--outcome', 'closed'])
    expect(shown.stdout).toContain(' closed ')
  })

  it('warns and keeps the result when the log cannot be written', async () => {
    const loop = await policyLoop()
    await mkdir(join(loop.stateDir, 'policy-log.jsonl'), { recursive: true })
    const done = await check(loop, fixture(), ['--json'])
    expect(done.code).toBe(0)
    expect(JSON.parse(done.stdout).nextStep).toEqual({ action: 'merge' })
    expect(done.stderr).toContain('supervisor: policy log not written to')
  })

  it('logs nothing without a stateDir in the config', async () => {
    const loop = await policyLoop()
    const config = JSON.parse(await readFile(loop.env.SUPERVISOR_CONFIG!, 'utf8'))
    delete config.stateDir
    await writeFile(loop.env.SUPERVISOR_CONFIG!, JSON.stringify(config))
    const done = await check(loop, fixture())
    expect(done).toMatchObject({ code: 0, stderr: '' })
    await expect(readFile(join(loop.stateDir, 'policy-log.jsonl'))).rejects.toMatchObject({
      code: 'ENOENT',
    })
  })

  it('logs a merge-record as recorded, and a refused one as not recorded', async () => {
    const loop = await policyLoop()
    expect((await record(loop, docs())).code).toBe(0)
    expect((await record(loop, fixture({ reviews: [] }))).code).toBe(1)
    const [done, refused] = (await entries(loop)) as [Record<string, any>, Record<string, any>]
    expect(done).toMatchObject({ source: 'merge-record', outcome: 'merge', recorded: true })
    expect(refused).toMatchObject({ source: 'merge-record', recorded: false })
    expect(refused.outcome).not.toBe('merge')
  })

  it('logs an allowed check whose record a stop refused as not recorded', async () => {
    const loop = await policyLoop()
    const stopping = async () => {
      await loop.cli(['stop', '--reason', 'mid-check'])
    }
    const stopped = await record(loop, docs(), [], HEAD, stopping)
    expect(stopped.code).toBe(3)
    expect(await entries(loop)).toMatchObject([{ outcome: 'merge', recorded: false }])
  })
})
