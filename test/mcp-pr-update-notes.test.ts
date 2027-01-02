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
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'
const DIFF = 'diff --git a/src/legacy-widget.ts b/src/legacy-widget.ts\ndeleted file mode 100644\n'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-update-notes-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('MCP pr_update validation-failed', () => {
  it('puts the audit warnings and advisories in the text as well as the structured content', async () => {
    let reads = 0
    const run = createFakeGh(
      withDiff({ code: 0, stdout: DIFF, stderr: '' }, (args) => {
        if (args[0] === 'issue')
          return okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
        const query = getFieldArg(args, 'query')
        if (query?.includes('issue(number:')) {
          // The taxonomy read before the audit succeeds; the audit's own read of the issue fails.
          if (reads++ < 3) {
            return okJson({ data: { repository: { issue: { state: 'OPEN', projectItems: {} } } } })
          }
          return { code: 1, stdout: '', stderr: 'insufficient_scopes' }
        }
        if (args.includes('--paginate')) return { code: 0, stdout: '', stderr: '' }
        return okJson({ milestone: null, title: VALID_TITLE, body: VALID_BODY })
      }),
    ).run
    const res = await callMcpTool(
      'pr_update',
      {
        repository: REPO,
        pr: 11,
        title: VALID_TITLE,
        body: `${VALID_BODY}\nCloses #3`,
        provenance: VALID_PROVENANCE,
      },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: run },
    )
    expect(res.isError).toBe(true)
    const notes = res.structuredContent as { advisories?: string[]; warnings?: string[] }
    const all = [...(notes.advisories ?? []), ...(notes.warnings ?? [])]
    expect(all.length).toBeGreaterThan(0)
    for (const note of all) expect(textContent(res)).toContain(note)
    expect(textContent(res)).toContain('[issue-supersession]')
  })
})
