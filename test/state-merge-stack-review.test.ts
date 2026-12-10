import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PullReview } from '../src/policy/code-review.js'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'
import { ALLOWED, REPO, sha, STACK, WHO, stackReady } from './helpers/merge-stack.js'

const check = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/state/merge-check.js', () => ({ checkedForRecord: check.fn }))

const read = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/policy/classify-gh.js', () => ({ readReviews: read.fn }))

const config = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../src/config/policy.js', async (original) => ({
  ...(await original<typeof import('../src/config/policy.js')>()),
  reviewerFromConfig: config.fn,
}))

const review = (head: string, verdict = 'Approve', state = 'COMMENTED'): PullReview => ({
  author: 'Reviewer',
  state,
  commit: head,
  body: `<!-- final-review sha=${head} verdict=${verdict} effort=medium -->`,
})

describe('supervisor state merge-stack review gate', () => {
  let loop: Loop
  const byPr = new Map<number, PullReview[]>()
  const run = async (args = WHO) =>
    await loop.cli(['state', 'merge-stack', '--pr', `${REPO}#8`, ...args], undefined, undefined, {
      shepherdStatus: stackReady,
      shepherdStack: async () => ({ repository: REPO, layers: STACK() }),
    })
  const approveAll = () => {
    byPr.set(7, [review(sha('a'))])
    byPr.set(8, [review(sha('b'))])
    byPr.set(9, [review(sha('c'))])
  }

  beforeEach(async () => {
    loop = await makeLoop()
    byPr.clear()
    approveAll()
    check.fn.mockReset().mockResolvedValue(ALLOWED)
    config.fn.mockReset().mockResolvedValue(undefined)
    read.fn.mockReset().mockImplementation(async (_run, _repo, pr: number) => byPr.get(pr) ?? [])
  })
  afterEach(cleanupLoops)

  it('records every layer with the review that was checked', async () => {
    const done = await run()
    expect(done).toMatchObject({ code: 0, stderr: '' })
    const stored = (await loop.state()).mergeRecords
    expect(stored.map((r: { review: string }) => r.review)).toEqual([
      `reviewer approved ${sha('a').slice(0, 12)}`,
      `reviewer approved ${sha('b').slice(0, 12)}`,
      `reviewer approved ${sha('c').slice(0, 12)}`,
    ])
  })

  it('takes the trusted reviewer from the config when --reviewer is not given', async () => {
    config.fn.mockResolvedValue('reviewer')
    const done = await run(['--always-human', 'clear'])
    expect(done.code).toBe(0)
    expect((await loop.state()).mergeRecords[0].review).toContain('reviewer approved')
  })

  it('gives the policy check the --reviewer account when the config names none', async () => {
    const done = await run()
    expect(done.code).toBe(0)
    expect(check.fn).toHaveBeenCalledTimes(3)
    for (const call of check.fn.mock.calls) {
      expect(call[4]).toBe('reviewer')
    }
  })

  it('refuses when a review is dismissed during the checks, and records nothing', async () => {
    check.fn.mockImplementation(async (ref: string) => {
      if (ref.endsWith('#9')) {
        byPr.set(8, [review(sha('b'), 'Comment')])
      }
      return ALLOWED
    })
    const refused = await run()
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(
      `${REPO}#8: the latest final review from reviewer is not an approval`,
    )
    expect(read.fn).toHaveBeenCalledTimes(6)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses when a layer is pushed during the second review read, and records nothing', async () => {
    let moved = false
    let reads = 0
    read.fn.mockImplementation(async (_run, _repo, pr: number) => {
      reads += 1
      moved = reads > 3
      return byPr.get(pr) ?? []
    })
    const refused = await loop.cli(
      ['state', 'merge-stack', '--pr', `${REPO}#8`, ...WHO],
      undefined,
      undefined,
      {
        shepherdStatus: stackReady,
        shepherdStack: async () => ({
          repository: REPO,
          layers: STACK().map((l) => (moved && l.pr === 9 ? { ...l, headRefOid: sha('e') } : l)),
        }),
      },
    )
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('the stack changed')
    expect(reads).toBe(6)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses when there is no trusted reviewer, before reading any review', async () => {
    const refused = await run(['--always-human', 'clear'])
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('no trusted reviewer')
    expect(read.fn).not.toHaveBeenCalled()
  })

  it('refuses a layer with no review, and records nothing', async () => {
    byPr.delete(8)
    const refused = await run()
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(`${REPO}#8: no final review from reviewer`)
    expect(refused.stderr).not.toContain(`${REPO}#7`)
    expect(check.fn).not.toHaveBeenCalled()
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a layer approved at an older head', async () => {
    byPr.set(9, [review(sha('d'))])
    const refused = await run()
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain(
      `${REPO}#9: the latest final review from reviewer is for another head`,
    )
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses a layer whose review only comments, and names every failing layer', async () => {
    byPr.set(7, [review(sha('a'), 'Comment')])
    byPr.delete(9)
    const refused = await run()
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain(
      `${REPO}#7: the latest final review from reviewer is not an approval`,
    )
    expect(refused.stderr).toContain(`${REPO}#9: no final review from reviewer`)
    expect(refused.stderr).not.toContain(`${REPO}#8`)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
