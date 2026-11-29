import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW, type Loop } from './helpers/loop.js'
import { fakeGh, file, fixture, HEAD, policyDir, type GhFixture } from './helpers/pull.js'

const PR = 'example-org/example-repo#7'
const WHO = ['--review', 'reviewer-login approved', '--always-human', 'clear, checker-login']
const review = { status: 'complete', value: 'pass', level: 'quick' }

/** A loop whose config names the pull-facts policy directory. */
async function policyLoop(): Promise<Loop> {
  return await makeLoop({
    mergeAuthority: {
      policy: policyDir('pull-facts'),
      policyEngine: 'supervisor',
      attendedOnly: true,
      hosts: ['workstation-1'],
      models: ['claude-sonnet'],
    },
  })
}

/** Run `state merge-record`, which checks the pull request itself from a fixture of GitHub. */
async function record(loop: Loop, gh: GhFixture, extra: string[] = [], head = HEAD) {
  const { run, calls } = fakeGh(gh)
  const flags = ['--pr', PR, '--head', head, ...WHO, ...extra]
  const shepherdStatus = async () => {
    if (gh.shepherd instanceof Error) throw gh.shepherd
    return gh.shepherd
  }
  const result = await loop.cli(['state', 'merge-record', ...flags], run, undefined, {
    shepherdStatus,
  })
  return { ...result, calls }
}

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
        seats: [
          { count: 1, from: ['bot:example-reviewer', '!pr/authors'], filledBy: expect.any(Array) },
        ],
        readiness: { ready: true, action: 'merge' },
        review: 'reviewer-login approved',
        alwaysHuman: 'clear, checker-login',
      },
    ])
    expect(Object.keys(stored[0])).toEqual(
      'pr head at rules classifiers seats readiness review alwaysHuman'.split(' '),
    )
    expect(JSON.parse(done.stdout)).toEqual(stored[0])
  })

  it('passes --classifiers through to the check, as policy check does', async () => {
    const loop = await policyLoop()
    const gh = fixture({ files: [file('docs/guide.md')], reviews: [] })
    const without = await record(loop, gh)
    expect(without.code).toBe(1)
    expect(without.stderr).toContain('next step is "request_review"')
    const path = join(dirname(loop.stateDir), 'classifiers.json')
    await writeFile(path, JSON.stringify({ 'claude/code_review': review }))
    const done = await record(loop, gh, ['--classifiers', path])
    expect(done).toMatchObject({ code: 0, stderr: '' })
    expect((await loop.state()).mergeRecords).toMatchObject([
      { classifiers: { 'claude/code_review': review }, seats: [] },
    ])
  })

  it('refuses classifiers collected for another head, or a file that is not classifiers', async () => {
    const loop = await policyLoop()
    const gh = fixture({ files: [file('docs/guide.md')], reviews: [] })
    const path = join(dirname(loop.stateDir), 'classifiers.json')
    const pull = { repository: 'example-org/example-repo', number: 7, head: 'c'.repeat(40) }
    await writeFile(path, JSON.stringify({ pull, 'claude/code_review': review }))
    const stale = await record(loop, gh, ['--classifiers', path])
    expect(stale).toMatchObject({ code: 1, stdout: '' })
    expect(stale.stderr).toContain('run the classifiers again')
    await writeFile(path, '[]')
    expect((await record(loop, gh, ['--classifiers', path])).stderr).toContain(
      'Classifiers JSON must be an object',
    )
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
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
})
