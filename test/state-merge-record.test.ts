import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, NOW } from './helpers/loop.js'
import { file, fixture, HEAD, type GhFixture } from './helpers/pull.js'
import { PR, policyLoop, record } from './helpers/merge-record.js'
describe('supervisor state merge-record', () => {
  afterEach(cleanupLoops)

  it('records a merge that its own check of the pull request allows', async () => {
    const loop = await policyLoop()
    const done = await record(loop, fixture())
    expect(done).toMatchObject({ code: 0, stderr: '' })
    expect(done.calls.length).toBeGreaterThan(0)
    const stored = (await loop.state()).mergeRecords
    expect(stored).toEqual([
      {
        pr: PR,
        head: HEAD,
        at: NOW,
        rules: [
          {
            purpose: 'Source changes merge once the reviewer bot approves',
            sourceFile: expect.stringContaining('approvals.yml'),
          },
        ],
        classifiers: {},
        clearedHits: [],
        seats: [
          { count: 1, from: ['bot:example-reviewer', '!pr/authors'], filledBy: expect.any(Array) },
        ],
        readiness: { ready: true, action: 'merge' },
        review: 'reviewer-login approved',
        alwaysHuman: 'clear, checker-login',
      },
    ])
    expect(Object.keys(stored[0])).toEqual(
      'pr head at rules classifiers clearedHits seats readiness review alwaysHuman'.split(' '),
    )
    expect(JSON.parse(done.stdout)).toEqual(stored[0])
  })

  it('refuses with exit 1 and a clear message when there is no config', async () => {
    const loop = await policyLoop()
    delete loop.env.SUPERVISOR_CONFIG
    const refused = await record(loop, fixture())
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('supervisor config')
    expect(refused.stderr).toContain('merge-record runs the policy check itself')
    expect(refused.calls).toEqual([])
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a check that would not merge, and records nothing', async () => {
    const loop = await policyLoop()
    const refusals: Array<[GhFixture, string]> = [
      [fixture({ reviews: [] }), 'the check\'s next step is "request_review"'],
      [fixture({ files: [file('README.md')] }), 'the check\'s next step is "escalate"'],
      [fixture({ pull: { draft: true } }), 'next step is "escalate" (The pull request is a draft)'],
      [
        fixture({ shepherd: { action: 'wait', headSha: HEAD } }),
        'the check\'s next step is "shepherd"',
      ],
      [fixture({ files: [] }), 'not "merge"'],
    ]
    for (const [gh, message] of refusals) {
      const refused = await record(loop, gh)
      expect(refused).toMatchObject({ code: 1, stdout: '' })
      expect(refused.stderr).toContain(`${message}`)
    }
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a head that is not the head GitHub has, and a pull request not of --pr', async () => {
    const loop = await policyLoop()
    const other = 'b'.repeat(40)
    const refused = await record(loop, fixture(), [], other)
    expect(refused).toEqual({
      code: 1,
      stdout: '',
      stderr: `merge-record: the check is of head ${HEAD}, not --head ${other}\n`,
      calls: expect.any(Array),
    })
    const moved = await record(loop, fixture({ headAfter: other }))
    expect(moved.code).toBe(1)
    expect(moved.stderr).toContain('got a new head')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a --pr or --head that is malformed', async () => {
    const loop = await policyLoop()
    for (const [flag, value] of [
      ['--pr', 'example-repo#7'],
      ['--head', 'a1b2c3d'],
    ]) {
      const refused = await record(loop, fixture(), [flag!, value!])
      expect(refused).toMatchObject({ code: 1, stderr: expect.stringContaining(`'${value}' must`) })
    }
  })

  it('takes no --check, --dir, --repo-dir or --input', async () => {
    const loop = await policyLoop()
    for (const flag of ['--check', '--dir', '--repo-dir', '--input']) {
      const refused = await record(loop, fixture(), [flag, 'x'])
      expect(refused).toMatchObject({ code: 2, stdout: '' })
      expect(refused.stderr).toContain(`Unknown option '${flag}'`)
      expect(refused.calls).toEqual([])
    }
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('exits 2 when a flag is missing or empty', async () => {
    const loop = await policyLoop()
    const all = ['--pr', PR, '--head', HEAD, '--review', 'r']
    for (let at = 0; at < all.length; at += 2) {
      const args = [...all.slice(0, at), ...all.slice(at + 2), '--always-human', 'clear']
      const result = await loop.cli(['state', 'merge-record', ...args])
      expect(result).toMatchObject({ code: 2, stdout: '' })
      expect(result.stderr).toContain(`${all[at]} is required`)
    }
    expect((await loop.cli(['state', 'merge-record', ...all])).stderr).toContain(
      '--always-human is required',
    )
    expect((await record(loop, fixture(), ['--review', '  '])).stderr).toContain(
      '--review must not be empty',
    )
  })

  it('refuses while the stop switch is set', async () => {
    const loop = await policyLoop()
    await loop.cli(['stop', '--reason', 'pause'])
    const stopped = await record(loop, fixture())
    expect(stopped).toMatchObject({ code: 3, stdout: '' })
    expect(stopped.stderr).toMatch(/^supervisor state merge-record: stopped by .+ \(pause\); /)
    expect(stopped.calls).toEqual([])
    await loop.cli(['resume'])
    expect((await record(loop, fixture())).code).toBe(0)
  })

  it('records under the loop-only switch', async () => {
    const loop = await policyLoop()
    await loop.cli(['stop', '--loop', '--reason', 'loop moved'])
    expect((await record(loop, fixture())).code).toBe(0)
    expect((await loop.state()).mergeRecords).toHaveLength(1)
  })
})
