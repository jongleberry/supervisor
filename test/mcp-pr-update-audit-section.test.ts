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
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'
const DIFF = 'diff --git a/src/legacy-widget.ts b/src/legacy-widget.ts\ndeleted file mode 100644\n'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-update-audit-section-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

const fakeGh = () =>
  createFakeGh((args) => {
    if (args[0] === 'issue') return okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
    if (args.includes('Accept: application/vnd.github.diff')) {
      return { code: 0, stdout: DIFF, stderr: '' }
    }
    const query = getFieldArg(args, 'query')
    if (query?.includes('issue(number:')) {
      return okJson({ data: { repository: { issue: { state: 'OPEN', projectItems: {} } } } })
    }
    return okJson({ number: 11, url: 'https://example.test/pull/11', nodeId: 'PR_11' })
  })

describe('MCP pr_update audit', () => {
  it('does not count a provenance field value as an issue disposition', async () => {
    const provenance = { ...VALID_PROVENANCE, fields: { machine: 'Closes #50' } }
    const res = await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 11, provenance, title: VALID_TITLE, body: VALID_BODY },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: fakeGh().run },
    )
    expect(res.isError).toBe(true)
    expect(textContent(res)).toContain('[issue-supersession] #50 ("Add legacyWidget")')
  })
})
