import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops } from './helpers/loop.js'
import { check, fixture, policyDir } from './helpers/pull.js'
import { policyLoop, record } from './helpers/merge-record.js'

describe('archived repositories', () => {
  afterEach(cleanupLoops)

  it('merge-record refuses an archived repository, naming it, and records nothing', async () => {
    const loop = await policyLoop()
    const refused = await record(loop, fixture({ pull: { archived: true } }))
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('The repository example-org/example-repo is archived')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('merge-record still records a repository that is not archived', async () => {
    const loop = await policyLoop()
    const done = await record(loop, fixture({ pull: { archived: false } }))
    expect(done.code).toBe(0)
  })

  it('the policy check escalates an archived repository with that reason', async () => {
    const result = await check(fixture({ pull: { archived: true } }), [
      '--dir',
      policyDir('pull-facts'),
      '--json',
    ])
    const { nextStep, blockers } = JSON.parse(result.stdout)
    expect(blockers).toEqual(['The repository example-org/example-repo is archived'])
    expect(nextStep.action).toBe('escalate')
  })
})
