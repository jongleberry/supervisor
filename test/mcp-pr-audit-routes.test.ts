import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  callMcpTool,
  createFakeGh,
  okJson,
  VALID_BODY,
  VALID_SECTION,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'
const DIFF = `diff --git a/src/routes/billing/+page.svelte b/src/routes/billing/+page.svelte
deleted file mode 100644
`

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-routes-'))
  configPath = await writePrConfig(temp, 'config.json', {
    scopes: [
      {
        owner: 'example-org',
        kind: 'org',
        repos: '*',
        provenance: { fields: ['machine'] },
        prAudit: { routePatterns: ['src/routes/{route}/+page.svelte'] },
      },
    ],
  })
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('configured route patterns', () => {
  it('pr_validate searches for the route a configured pattern finds', async () => {
    const fake = createFakeGh((args) => {
      if (args[0] === 'issue') return okJson([])
      if (args.includes('Accept: application/vnd.github.diff')) {
        return { code: 0, stdout: DIFF, stderr: '' }
      }
      return okJson({})
    })
    await callMcpTool(
      'pr_validate',
      {
        repository: REPO,
        pr: 11,
        title: VALID_TITLE,
        body: VALID_BODY,
        provenanceSection: VALID_SECTION,
      },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: fake.run },
    )
    const searches = fake.calls.filter((c) => c.args[0] === 'issue').map((c) => c.args[5])
    expect(searches).toContain('/billing')
  })
})
