import { describe, expect, it } from 'vitest'
import { VALID_BLOCK } from './helpers/pr.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
import { pageOf, provenance, pullNode, sessionsFile, world } from './helpers/pr-ownership.js'

const shepherdBlock = VALID_BLOCK.replace('role: author', 'role: shepherd').replace(
  'session-123',
  'gone-session',
)

describe('supervisor pr ownership reads the description first', () => {
  it('takes the owner from the description, falling back to older comments', async () => {
    const pulls = [
      // The description wins over an older comment naming a live session.
      pullNode({
        number: 1,
        body: `Text\n\n${shepherdBlock}`,
        comments: [{ body: provenance('live-1') }],
      }),
      // A live owner in the description needs no comment.
      pullNode({ number: 2, body: VALID_BLOCK.replace('session-123', 'live-1') }),
      // An older PR keeps its owner through its comment.
      pullNode({ number: 3, comments: [{ body: provenance('gone-comment') }] }),
      // A description whose role claims nothing falls through to the comments, then to unowned.
      pullNode({ number: 4, body: VALID_BLOCK.replace('role: author', 'role: reviewer') }),
    ]
    const gh = world([pageOf(pulls)], {})
    const file = await sessionsFile([{ id: 'live-1', harness: 'claude' }])
    const res = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
    expect(res.stdout).toBe(
      [
        '#1  PR 1',
        '  stale: shepherd session gone-session is not live',
        '#3  PR 3',
        '  stale: author session gone-comment is not live',
        '#4  PR 4',
        '  unowned: no usable provenance',
        '',
      ].join('\n'),
    )
  })
})
