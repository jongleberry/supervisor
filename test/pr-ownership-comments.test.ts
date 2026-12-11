import { describe, expect, it } from 'vitest'
import type { ProcessResult } from '../src/state/process.js'
import { createFakeGh, getFieldArg, okJson } from './helpers/pr.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
import { pageOf, provenance, pullNode, sessionsFile } from './helpers/pr-ownership.js'

const plain = { body: 'hello' }

function withHistory(number: number, startCursor: string | null, extra = {}) {
  const node = pullNode({ number, ...extra })
  return {
    ...node,
    comments: {
      pageInfo: { hasPreviousPage: startCursor !== null, startCursor },
      nodes: node.comments.nodes.length > 0 ? node.comments.nodes : [plain],
    },
  }
}

function olderPage(nodes: unknown[], startCursor: string | null) {
  return okJson({
    data: {
      repository: {
        pullRequest: {
          comments: { pageInfo: { hasPreviousPage: startCursor !== null, startCursor }, nodes },
        },
      },
    },
  })
}

const comment = (body: string) => ({ body, author: { login: 'jonathanong' } })

function run(pulls: unknown[], older: Record<string, ProcessResult>) {
  return createFakeGh((args) => {
    const query = getFieldArg(args, 'query') ?? ''
    if (query.includes('pullRequests(')) return pageOf(pulls)
    return older[`${getFieldArg(args, 'number')}:${getFieldArg(args, 'before')}`]!
  })
}

async function ownership(pulls: unknown[], older: Record<string, ProcessResult>) {
  const file = await sessionsFile([{ id: 'live-1', harness: 'claude' }])
  return await runPrCli(['pr', 'ownership', REPO, '--sessions', file], run(pulls, older).run)
}

describe('supervisor pr ownership with long comment histories', () => {
  it('pages back through older comments to find the owner', async () => {
    const res = await ownership(
      [
        withHistory(1, 'c1'),
        withHistory(2, 'd1'),
        withHistory(3, 'e1', { comments: [{ body: provenance('live-1') }] }),
        { ...withHistory(4, 'f1'), author: null },
      ],
      {
        '1:c1': olderPage([comment('x')], 'c2'),
        '1:c2': olderPage([comment(provenance('live-1'))], null),
        '2:d1': olderPage([comment('x')], null),
      },
    )
    expect(res.stdout).toBe(
      '#2  PR 2\n  unowned: no usable provenance\n#4  PR 4\n  unowned: no usable provenance\n',
    )
  })

  it('exits 1 on a malformed or looping older-comments read', async () => {
    const bad = [
      okJson({}),
      okJson({ data: {} }),
      okJson({ data: { repository: { pullRequest: null } } }),
      okJson({ data: { repository: { pullRequest: { comments: { nodes: 1 } } } } }),
      olderPage([comment('x')], 'c1'),
    ]
    for (const body of bad) {
      const res = await ownership([withHistory(1, 'c1')], { '1:c1': body })
      expect(res.code).toBe(1)
      expect(res.stderr).toContain('supervisor pr ownership:')
    }
    const numeric = okJson({
      data: {
        repository: {
          pullRequest: {
            comments: { pageInfo: { hasPreviousPage: true, startCursor: 5 }, nodes: [] },
          },
        },
      },
    })
    expect((await ownership([withHistory(1, 'c1')], { '1:c1': numeric })).code).toBe(1)
  })
})
