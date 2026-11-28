import { describe, expect, it } from 'vitest'
import { listProvenancePulls } from '../src/pr/list.js'
import { PROVENANCE_MARKER } from '../src/pr/provenance.js'
import type { RunProcess } from '../src/state/process.js'
import { getFieldArg, okJson } from './helpers/pr.js'
import { makePullNode, REPO } from './helpers/pr-list.js'

describe('supervisor pr list pagination', () => {
  it('paginates pull requests and comments, ignoring non-author markers and stopping on match', async () => {
    const calls: string[] = []
    const run: RunProcess = async (_cmd, args) => {
      const query = getFieldArg(args, 'query') ?? ''
      const cursor = getFieldArg(args, 'cursor')
      const number = getFieldArg(args, 'number')
      calls.push(number ? `comments:${number}:${cursor}` : `pulls:${cursor ?? 'first'}`)

      if (query.includes('pullRequests(')) {
        const nodes =
          cursor === undefined
            ? [
                makePullNode({
                  number: 30,
                  title: 'Matched page 1',
                  comments: [`${PROVENANCE_MARKER}\n- harness: claude-code`],
                  hasNextComments: true,
                  commentsEndCursor: 'unused',
                }),
                makePullNode({
                  number: 10,
                  title: 'Spoofed page 1, author matched page 3',
                  comments: [
                    { body: `${PROVENANCE_MARKER}\n- harness: claude-code`, author: 'outsider' },
                  ],
                  hasNextComments: true,
                  commentsEndCursor: 'c-10-p2',
                }),
              ]
            : [
                makePullNode({
                  number: 25,
                  title: 'Only spoofed comments',
                  comments: ['c1'],
                  hasNextComments: true,
                  commentsEndCursor: 'c-25-p2',
                }),
              ]
        const pageInfo =
          cursor === undefined
            ? { hasNextPage: true, endCursor: 'pr-page-2' }
            : { hasNextPage: false, endCursor: null }
        return okJson({ data: { repository: { pullRequests: { pageInfo, nodes } } } })
      }
      const comments =
        number === '10' && cursor === 'c-10-p2'
          ? {
              pageInfo: { hasNextPage: true, endCursor: 'c-10-p3' },
              nodes: [{ body: 'other', author: { login: 'jonathanong' } }],
            }
          : number === '10' && cursor === 'c-10-p3'
            ? {
                pageInfo: { hasNextPage: true, endCursor: 'c-10-p4' },
                nodes: [
                  {
                    body: `${PROVENANCE_MARKER}\n- harness: claude-code`,
                    author: { login: 'jonathanong' },
                  },
                ],
              }
            : {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    body: `${PROVENANCE_MARKER}\n- harness: claude-code`,
                    author: { login: 'someone-else' },
                  },
                ],
              }
      return okJson({ data: { repository: { pullRequest: { comments } } } })
    }

    const pulls = await listProvenancePulls(run, REPO)
    expect(pulls.map((p) => p.number)).toEqual([10, 30])
    expect(calls).toEqual([
      'pulls:first',
      'comments:10:c-10-p2',
      'comments:10:c-10-p3',
      'pulls:pr-page-2',
      'comments:25:c-25-p2',
    ])
  })
})
