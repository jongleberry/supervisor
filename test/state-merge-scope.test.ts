import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'
import { ALLOWED, REPO, sha, STACK, stackReady } from './helpers/merge-stack.js'

const check = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/state/merge-check.js', () => ({
  checkedForRecord: check.fn,
  refuse: (message: string) => {
    throw new Error(message)
  },
}))
vi.mock('../src/state/merge-stack-review.js', () => ({
  trustedReviewer: async () => 'reviewer',
  approvedReviews: async (_repository: string, layers: { pr: number }[]) =>
    new Map(layers.map((l) => [l.pr, `reviewer approved ${l.pr}`])),
}))

const example = JSON.parse(
  await readFile(new URL('../examples/config.example.json', import.meta.url), 'utf8'),
)
const scope = example.scopes[0]

/** A loop whose only scope is the example's, in `mode`. */
async function loopIn(mode: 'enforce' | 'report'): Promise<Loop> {
  return await makeLoop({ scopes: [{ ...scope, mode }] })
}

describe('merge-record and merge-stack refuse a repository outside an enforce scope', () => {
  let loop: Loop
  const stacks = vi.fn()
  const record = async (repo = REPO) =>
    await loop.cli(
      ['state', 'merge-record', '--pr', `${repo}#7`, '--head', sha('a')].concat([
        '--review',
        'reviewer approved',
        '--always-human',
        'clear, checker',
      ]),
    )
  const stack = async (repo = REPO) =>
    await loop.cli(
      ['state', 'merge-stack', '--pr', `${repo}#8`, '--always-human', 'clear, checker'],
      undefined,
      undefined,
      { shepherdStack: stacks, shepherdStatus: stackReady },
    )

  beforeEach(() => {
    check.fn.mockReset().mockResolvedValue(ALLOWED)
    stacks.mockReset().mockResolvedValue({ repository: REPO, layers: STACK() })
  })
  afterEach(cleanupLoops)

  it('records both commands in an enforce scope, as before', async () => {
    loop = await loopIn('enforce')
    expect(await record()).toMatchObject({ code: 0, stderr: '' })
    expect(await stack()).toMatchObject({ code: 0, stderr: '' })
    expect((await loop.state()).mergeRecords.map((r: { pr: string }) => r.pr)).toEqual(
      [7, 7, 8, 9].map((n) => `${REPO}#${n}`),
    )
  })

  it('refuses both commands in a report-mode scope, before any check, recording nothing', async () => {
    loop = await loopIn('report')
    const why = `${REPO} is in a report-mode scope, so the supervisor merges nothing there\n`
    expect(await record()).toEqual({ code: 1, stdout: '', stderr: `merge-record: ${why}` })
    expect(await stack()).toEqual({ code: 1, stdout: '', stderr: `merge-stack: ${why}` })
    expect(check.fn).not.toHaveBeenCalled()
    expect(stacks).not.toHaveBeenCalled()
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses both commands for a repository no scope covers, recording nothing', async () => {
    loop = await loopIn('enforce')
    const repos = [
      'other-org/example-repo',
      'example-org/archived-repo',
      'example-org/Archived-Repo',
    ]
    for (const repo of repos) {
      const why = `no scope in the supervisor config covers ${repo}, so the supervisor merges nothing there\n`
      expect(await record(repo)).toEqual({ code: 1, stdout: '', stderr: `merge-record: ${why}` })
      expect(await stack(repo)).toEqual({ code: 1, stdout: '', stderr: `merge-stack: ${why}` })
    }
    expect(check.fn).not.toHaveBeenCalled()
    expect(stacks).not.toHaveBeenCalled()
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('records where an enforce scope and a report scope both cover the repository', async () => {
    loop = await makeLoop({
      scopes: [
        { ...scope, mode: 'report' },
        { ...scope, mode: 'enforce' },
      ],
    })
    expect(await record()).toMatchObject({ code: 0, stderr: '' })
  })
})
