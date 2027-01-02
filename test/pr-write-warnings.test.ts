import { withDiff } from './helpers/git-diff.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { textContent } from './helpers/mcp.js'
import { REPO } from './helpers/pr-list.js'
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

let temp: string
let env: Record<string, string>
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-pr-write-'))
  env = { SUPERVISOR_CONFIG: await writePrConfig(temp, 'config.json') }
})
afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

const common = { repository: REPO, title: VALID_TITLE, provenance: VALID_PROVENANCE }
const create = { ...common, head: 'topic', base: 'main', body: VALID_BODY + '\n\nCloses #17' }
const update = { ...common, pr: 42, issue: 17, body: VALID_BODY }
const milestone = { number: 3, title: 'Next' }
const warning = `Could not read projects for ${REPO}#17. Skipped copying projects: gh api graphql exited 1: required scopes: read:project`

function refusedProjects() {
  return createFakeGh(
    withDiff({ code: 1, stdout: '', stderr: '' }, (args) => {
      const query = getFieldArg(args, 'query')
      if (query?.includes('projectItems'))
        return { code: 1, stdout: '', stderr: 'required scopes: read:project' }
      if (query?.includes('issue(number:'))
        return okJson({
          data: { repository: { issue: { milestone: { ...milestone, state: 'OPEN' } } } },
        })
      if (args.includes('--paginate')) return { code: 0, stdout: '', stderr: '' }
      return okJson({ number: 42, url: 'u', nodeId: 'n' })
    }),
  )
}

it('creates with the open milestone and reports the skipped projects in both MCP outputs', async () => {
  const gh = refusedProjects()
  const result = await callMcpTool('pr_create', create, { env, runProcess: gh.run })
  expect(result.structuredContent).toMatchObject({
    pr: 42,
    inherited: { issue: 17, milestone, projects: [] },
    warnings: [warning],
  })
  expect(textContent(result)).toContain(warning)
  expect(
    gh.calls.some(
      ({ args }) =>
        args.includes('PATCH') &&
        args.includes(`repos/${REPO}/issues/42`) &&
        args.includes('milestone=3'),
    ),
  ).toBe(true)
  expect(
    gh.calls.some(({ args }) => getFieldArg(args, 'query')?.includes('addProjectV2ItemById')),
  ).toBe(false)
})

it('returns both project and audit warnings in both MCP outputs on update', async () => {
  const result = await callMcpTool('pr_update', update, { env, runProcess: refusedProjects().run })
  expect(result.structuredContent).toMatchObject({
    pr: 42,
    inherited: { issue: 17, milestone, projects: [] },
    warnings: [warning, expect.stringContaining('Supersession search failed')],
  })
  expect(textContent(result)).toContain(warning)
  expect(textContent(result)).toContain('Supersession search failed')
})
