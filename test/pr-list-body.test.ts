import { describe, expect, it } from 'vitest'
import { okJson, VALID_BLOCK } from './helpers/pr.js'
import { makePullNode, REPO, runPrCli } from './helpers/pr-list.js'

describe('supervisor pr list reads the description first', () => {
  it('selects a PR whose description holds the section, and ignores a half-written one', async () => {
    const run = async () =>
      okJson({
        data: {
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                makePullNode({
                  number: 3,
                  title: 'New',
                  body: `Intro\n\n${VALID_BLOCK}`,
                  comments: [],
                }),
                makePullNode({
                  number: 6,
                  title: 'Deleted author',
                  author: null,
                  body: VALID_BLOCK,
                  comments: [],
                }),
                makePullNode({
                  number: 4,
                  title: 'Unclosed',
                  body: '<!-- supervisor:provenance v1 -->\n- role: author',
                  comments: [],
                }),
                makePullNode({
                  number: 5,
                  title: 'Older',
                  comments: [{ body: '<!-- supervisor:provenance v1 -->\n- role: author' }],
                }),
              ],
            },
          },
        },
      })
    const res = await runPrCli(['pr', 'list', REPO, '--json'], run)
    expect(res.code).toBe(0)
    expect((JSON.parse(res.stdout) as Array<{ number: number }>).map((p) => p.number)).toEqual([
      3, 5, 6,
    ])
  })
})
