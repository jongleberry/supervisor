import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { check, fixture, HEAD, OLD_HEAD, REPO, policyDir } from './helpers/pull.js'

const DIR = ['--dir', policyDir('pull-facts')]
const layered = (name: string) =>
  fileURLToPath(new URL(`./fixtures/policies/layered/${name}`, import.meta.url))

describe('asking pr-shepherd whether the head can merge', () => {
  it('fails closed, exit 2 and no output, when pr-shepherd names another head', async () => {
    const result = await check(fixture({ shepherd: { action: 'merge', headSha: OLD_HEAD } }), DIR)
    expect(result.stderr).toBe(`${REPO}#7 got a new head while pr-shepherd read it\n`)
    expect(result.stdout).toBe('')
    expect(result.code).toBe(2)
  })

  it('compares the heads without regard to case', async () => {
    const shepherd = { action: 'merge', headSha: HEAD.toUpperCase() }
    const result = await check(fixture({ shepherd }), [...DIR, '--json'])
    expect(result.code).toBe(0)
  })

  it('counts a stack-ready answer as ready, with pr-shepherd action kept, only when it says so', async () => {
    const ready = { action: 'cancel', headSha: HEAD, stackReady: true as const }
    const stackReady = await check(fixture({ shepherd: ready }), [...DIR, '--json'])
    expect(stackReady.code).toBe(0)
    expect(JSON.parse(stackReady.stdout)).toMatchObject({
      readiness: { ready: true, action: 'cancel' },
      nextStep: { action: 'merge' },
    })
    const plain = await check(fixture({ shepherd: { action: 'cancel', headSha: HEAD } }), [
      ...DIR,
      '--json',
    ])
    expect(JSON.parse(plain.stdout)).toMatchObject({ readiness: { ready: false } })
    expect(plain.code).not.toBe(0)
  })

  it('reports a stack handoff as its own field of the shepherd next step, only when pr-shepherd gave one', async () => {
    const stackHandoff = { stack: 3, layer: 1, of: 3 }
    const handed = { action: 'triage', headSha: HEAD, stackHandoff }
    const result = await check(fixture({ shepherd: handed }), [...DIR, '--json'])
    expect(JSON.parse(result.stdout)).toMatchObject({
      nextStep: { action: 'shepherd' },
      stackHandoff,
      readiness: { stackHandoff },
    })
    const log = 'native stack handoff: a check by that name is pending'
    const waiting = await check(fixture({ shepherd: { action: 'wait', headSha: HEAD, log } }), [
      ...DIR,
      '--json',
    ])
    expect(JSON.parse(waiting.stdout)).toMatchObject({ nextStep: { action: 'shepherd' } })
    expect(JSON.parse(waiting.stdout)).not.toHaveProperty('stackHandoff')
  })

  it('fails closed when pr-shepherd throws, and never reports the head ready', async () => {
    const result = await check(fixture({ shepherd: new Error('GitHub is down') }), [
      ...DIR,
      '--print-input',
    ])
    expect(result.stderr).toBe(`pr-shepherd could not read ${REPO}#7: GitHub is down\n`)
    expect(result.stdout).toBe('')
    expect(result.code).toBe(2)
  })

  it('asks about the pull request from the current directory without --repo-dir', async () => {
    const result = await check(fixture(), DIR)
    expect(result.shepherdCalls).toEqual([[`${REPO}#7`, process.cwd()]])
  })

  it('asks from the --repo-dir checkout when it is given', async () => {
    const options = ['--dir', layered('supervisor'), '--repo-dir', layered('repo-plain')]
    const result = await check(fixture(), options)
    expect(result.shepherdCalls).toEqual([[`${REPO}#7`, layered('repo-plain')]])
  })
})
