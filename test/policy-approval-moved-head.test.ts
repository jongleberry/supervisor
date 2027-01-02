import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { reviewedHead } from '../src/policy/code-review.js'
import { check, DEV, fakeGh, fixture, HEAD, OLD_HEAD, REPO, REVIEWER } from './helpers/pull.js'
import { collectPullFacts, REVIEWS_JQ } from '../src/policy/facts.js'
import type { GhFixture } from './helpers/pull.js'

const BEFORE = '2026-01-01T10:00:00Z'
const PUSH = '2026-01-01T10:00:38Z'
const AFTER = '2026-01-01T10:05:00Z'

const marker = (sha: string) => `<!-- final-review sha=${sha} verdict=Approve effort=low -->`
const approval = (extra: Record<string, unknown>, user: unknown = REVIEWER) => ({
  user,
  state: 'APPROVED',
  commit: HEAD,
  ...extra,
})

async function approvedBy(overrides: Partial<GhFixture>) {
  const { run, calls } = fakeGh(fixture({ forcePushes: [{ at: PUSH }], ...overrides }))
  const { facts } = await collectPullFacts(run, REPO, 7, {
    teams: [],
    status: async () => ({ action: 'merge', headSha: HEAD }),
    cwd: '/',
    diffSource: { env: {} },
  })
  return {
    approvedBy: facts?.approvedBy,
    readTimeline: calls.some((args) => args.some((arg) => arg.includes('/timeline?'))),
  }
}

describe('an approval whose commit GitHub moved onto a force-pushed head', () => {
  it('does not count when its marker names the old head', async () => {
    const reviews = [approval({ marker: marker(OLD_HEAD), submitted: BEFORE })]
    expect(await approvedBy({ reviews })).toEqual({ approvedBy: [], readTimeline: false })
  })

  it('counts when its marker names the current head, without reading the timeline', async () => {
    const reviews = [approval({ marker: marker(HEAD), submitted: AFTER })]
    expect(await approvedBy({ reviews })).toEqual({
      approvedBy: ['bot:example-reviewer'],
      readTimeline: false,
    })
  })

  it('does not count when its marker is malformed', async () => {
    const reviews = [approval({ marker: '<!-- final-review sha=short -->', submitted: AFTER })]
    expect((await approvedBy({ reviews })).approvedBy).toEqual([])
  })

  it.each([
    ['older than the push', BEFORE, []],
    ['at the time of the push', PUSH, []],
    ['newer than the push', AFTER, ['dev-one']],
    ['of no known time', undefined, []],
  ])('without a marker, an approval %s', async (_name, submitted, expected) => {
    const reviews = [approval({ marker: null, submitted }, DEV)]
    expect((await approvedBy({ reviews })).approvedBy).toEqual(expected)
  })

  it('compares with the last of several force-pushes', async () => {
    const forcePushes = [{ at: '2026-01-01T11:00:00Z' }, { at: PUSH }]
    const reviews = [approval({ marker: null, submitted: AFTER }, DEV)]
    expect((await approvedBy({ reviews, forcePushes })).approvedBy).toEqual([])
  })

  it('counts an unmarked approval when the head was never force-pushed', async () => {
    const reviews = [approval({ marker: null, submitted: BEFORE }, DEV)]
    expect((await approvedBy({ reviews, forcePushes: [] })).approvedBy).toEqual(['dev-one'])
  })

  it('refuses the check when a force-push has no time or the timeline cannot be read', async () => {
    const reviews = [approval({ marker: null, submitted: AFTER }, DEV)]
    await expect(approvedBy({ reviews, forcePushes: [{ at: null }] })).rejects.toThrow(
      'force-push time',
    )
    await expect(approvedBy({ reviews, forcePushes: [{ at: 'soon' }] })).rejects.toThrow(
      'not a date',
    )
    await expect(approvedBy({ reviews, raw: { '/timeline?': 1 } })).rejects.toThrow('exited 1')
  })

  it('makes policy check ask for a review instead of a merge', async () => {
    const stale = [approval({ marker: marker(OLD_HEAD), submitted: BEFORE })]
    const fresh = [approval({ marker: marker(HEAD), submitted: AFTER })]
    const step = async (reviews: unknown[]) =>
      JSON.parse((await check(fixture({ reviews, forcePushes: [{ at: PUSH }] }))).stdout).nextStep
        .action
    expect(await step(fresh)).toBe('merge')
    expect(await step(stale)).toBe('request_review')
  })
})

describe('the filter that cuts the marker out of a review body', () => {
  /** The shape of a real final review: another comment that starts alike comes first. */
  const final = (line: string) =>
    `<!-- final-review-id 0b1c -->\n${line}\n<!-- final-review-description 2f2f -->\n\n## [Approve]\n`

  it.each([
    ['a final review', final(marker(OLD_HEAD)), OLD_HEAD],
    ['a marker with a stray >', final('<!-- final-review sha=> -->'), null],
    ['a marker that never closes', final('<!-- final-review sha=abc'), null],
    ['a body with no marker', 'Looks good', undefined],
    ['an empty body', '', undefined],
    ['no body', null, undefined],
  ])('reads %s', (_name, body, expected) => {
    const raw = {
      user: { login: 'example-reviewer[bot]', type: 'Bot', id: 1 },
      state: 'APPROVED',
      commit_id: HEAD,
      submitted_at: AFTER,
      body,
    }
    const out = execFileSync('jq', ['-c', REVIEWS_JQ], {
      input: JSON.stringify([raw]),
      encoding: 'utf8',
    })
    const { marker: cut, ...kept } = JSON.parse(out)
    expect(reviewedHead(cut)).toBe(expected)
    expect(kept).toEqual({
      user: { login: 'example-reviewer[bot]', type: 'Bot' },
      state: 'APPROVED',
      commit: HEAD,
      submitted: AFTER,
    })
  })
})
