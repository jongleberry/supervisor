import { withDiff } from './helpers/git-diff.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { textContent } from './helpers/mcp.js'
import {
  callMcpTool,
  createFakeGh,
  getFieldArg,
  okJson,
  VALID_BODY,
  VALID_BLOCK,
  VALID_RENDERED,
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-update-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('MCP pr_update', () => {
  it('updates the PR body with the section, and inherits taxonomy', async () => {
    const gh = createFakeGh(
      withDiff({ code: 0, stdout: '', stderr: '' }, (args) => {
        if (args.includes('graphql') && getFieldArg(args, 'query')?.includes('issue(number:')) {
          return okJson({
            data: {
              repository: {
                issue: {
                  milestone: { number: 2, state: 'OPEN', title: 'M2' },
                  projectItems: {
                    nodes: [{ project: { id: 'PVT_2', title: 'Board', closed: false } }],
                  },
                },
              },
            },
          })
        }
        if (args.includes('graphql')) {
          return okJson({ data: { addProjectV2ItemById: { item: { id: 'PVTI_2' } } } })
        }
        if (args.includes(`repos/${REPO}/pulls/11`)) {
          return okJson({ number: 11, url: `https://github.com/${REPO}/pull/11`, nodeId: 'PR_11' })
        }
        return okJson({ milestone: 2 })
      }),
    )

    const body = `${VALID_BODY}\n\nResolves example-org/example-repo#17`
    const res = await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 11, title: VALID_TITLE, body, provenance: VALID_PROVENANCE },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
    )

    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toEqual({
      repository: REPO,
      pr: 11,
      url: `https://github.com/${REPO}/pull/11`,
      provenance: VALID_RENDERED,
      redacted: false,
      warnings: [],
      inherited: {
        issue: 17,
        milestone: { number: 2, title: 'M2' },
        projects: [{ id: 'PVT_2', title: 'Board' }],
      },
    })
    const patch = gh.calls.find((c) => c.args.includes('PATCH'))
    expect(getFieldArg(patch!.args, 'body')).toBe(`${body}\n\n${VALID_BLOCK}`)
    expect(gh.calls.some((c) => c.args.some((a) => a.includes('/comments')))).toBe(false)
  })

  it('rejects bad update arguments without calling gh', async () => {
    const env = { SUPERVISOR_CONFIG: configPath }
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ repository: REPO, pr: '1', provenance: VALID_PROVENANCE }, 'pr must be an integer.'],
      [
        { repository: REPO, pr: 1, title: 9, provenance: VALID_PROVENANCE },
        'title must be a string.',
      ],
      [
        { repository: REPO, pr: 1, body: 9, provenance: VALID_PROVENANCE },
        'body must be a string.',
      ],
      [
        { repository: REPO, pr: 1, issue: -1, provenance: VALID_PROVENANCE },
        'must be a positive integer for issue.',
      ],
    ]
    for (const [args, message] of cases) {
      const res = await callMcpTool('pr_update', args, { env })
      expect(res.isError, message).toBe(true)
      expect(res.structuredContent, message).toEqual({ code: 'invalid-argument' })
      expect(textContent(res)).toContain(message)
    }
  })
})
