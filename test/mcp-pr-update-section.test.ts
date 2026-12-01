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
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-update-section-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('MCP pr_update provenance section', () => {
  it('reads the current body and replaces only the section when a shepherd takes over', async () => {
    const current = `${VALID_BODY}\n\n${VALID_BLOCK}`
    const gh = createFakeGh((args) => {
      if (args.includes(`repos/${REPO}/pulls/15`) && !args.includes('PATCH')) {
        return okJson({
          number: 15,
          url: `https://github.com/${REPO}/pull/15`,
          nodeId: 'PR_15',
          title: VALID_TITLE,
          body: current,
        })
      }
      return okJson({ number: 15, url: `https://github.com/${REPO}/pull/15`, nodeId: 'PR_15' })
    })
    const shepherd = { ...VALID_PROVENANCE, role: 'shepherd', session: 'session-456' }

    const res = await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 15, provenance: shepherd },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
    )
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({
      pr: 15,
      inherited: { issue: null, milestone: null, projects: [] },
    })
    const patch = gh.calls.find((c) => c.args.includes('PATCH'))
    const written = getFieldArg(patch!.args, 'body')!
    expect(written).toBe(
      `${VALID_BODY}\n\n${VALID_BLOCK.replace('role: author', 'role: shepherd').replace('session-123', 'session-456')}`,
    )
    expect(written.match(/supervisor:provenance v1/g)).toHaveLength(1)
    expect(getFieldArg(patch!.args, 'title')).toBeUndefined()
  })

  it('does not write when the current description already holds the same section', async () => {
    const gh = createFakeGh((args) => {
      if (args.includes(`repos/${REPO}/pulls/17`)) {
        return okJson({
          number: 17,
          url: `https://github.com/${REPO}/pull/17`,
          nodeId: 'PR_17',
          title: VALID_TITLE,
          body: `${VALID_BODY}\n\n${VALID_BLOCK}`,
        })
      }
      return okJson({})
    })
    const res = await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 17, provenance: VALID_PROVENANCE },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
    )
    expect(res.isError).toBeFalsy()
    expect(gh.calls.some((c) => c.args.includes('PATCH'))).toBe(false)
  })

  it('sends the title with the body, and the body alone, when updating one field', async () => {
    const respond = (args: string[]) => {
      if (args.includes(`repos/${REPO}/pulls/16`) && !args.includes('PATCH')) {
        return okJson({
          number: 16,
          url: `https://github.com/${REPO}/pull/16`,
          nodeId: 'PR_16',
          title: VALID_TITLE,
          body: VALID_BODY,
        })
      }
      return okJson({ number: 16, url: `https://github.com/${REPO}/pull/16`, nodeId: 'PR_16' })
    }
    const env = { SUPERVISOR_CONFIG: configPath }
    const titleOnly = createFakeGh(respond)
    await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 16, title: 'Better title', provenance: VALID_PROVENANCE },
      { env, runProcess: titleOnly.run },
    )
    const titlePatch = titleOnly.calls.find((c) => c.args.includes('PATCH'))
    expect(getFieldArg(titlePatch!.args, 'title')).toBe('Better title')
    expect(getFieldArg(titlePatch!.args, 'body')).toBe(`${VALID_BODY}\n\n${VALID_BLOCK}`)

    const bodyOnly = createFakeGh(respond)
    await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 16, body: `${VALID_BODY}\n\nMore.`, provenance: VALID_PROVENANCE },
      { env, runProcess: bodyOnly.run },
    )
    const bodyPatch = bodyOnly.calls.find((c) => c.args.includes('PATCH'))
    expect(getFieldArg(bodyPatch!.args, 'title')).toBeUndefined()
    expect(getFieldArg(bodyPatch!.args, 'body')).toContain('More.')
  })

  it('rejects a caller body that already holds the supervisor marker', async () => {
    const gh = createFakeGh(() => okJson({}))
    const res = await callMcpTool(
      'pr_update',
      {
        repository: REPO,
        pr: 18,
        title: VALID_TITLE,
        body: `${VALID_BODY}\n\n${VALID_BLOCK}`,
        provenance: VALID_PROVENANCE,
      },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
    )
    expect(res.isError).toBe(true)
    expect(textContent(res)).toContain('provenance-in-body')
    expect(gh.calls).toHaveLength(0)
  })
})
