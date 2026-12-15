import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { textContent } from './helpers/mcp.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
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
  return createFakeGh((args) => {
    const query = getFieldArg(args, 'query')
    if (query?.includes('projectItems'))
      return { code: 1, stdout: '', stderr: 'required scopes: read:project' }
    if (query?.includes('issue(number:'))
      return okJson({
        data: { repository: { issue: { milestone: { ...milestone, state: 'OPEN' } } } },
      })
    if (args.includes('Accept: application/vnd.github.diff'))
      return { code: 1, stdout: '', stderr: 'diff unavailable' }
    if (args.includes('--paginate')) return { code: 0, stdout: '', stderr: '' }
    return okJson({ number: 42, url: 'u', nodeId: 'n' })
  })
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

it.each([
  ['create', create],
  ['update', update],
] as const)('prints write warnings from pr %s', async (command, input) => {
  const path = join(temp, command + '.json')
  await writeFile(path, JSON.stringify(input))
  const result = await runPrCli(['pr', command, path], refusedProjects().run, env)
  expect(result.stderr).toBe('')
  expect(result.code).toBe(0)
  const output = JSON.parse(result.stdout)
  expect(output.warnings).toContain(warning)
  if (command === 'update')
    expect(output.warnings).toContainEqual(expect.stringContaining('files API metadata'))
})

it('reports usage, malformed input and tool errors', async () => {
  const run = refusedProjects().run
  expect((await runPrCli(['pr', 'create'], run)).code).toBe(2)
  const path = join(temp, 'invalid.json')
  await writeFile(path, 'null')
  expect((await runPrCli(['pr', 'update', path], run)).stderr).toContain('Expected a JSON object')
  await writeFile(path, '{}')
  expect((await runPrCli(['pr', 'create', path], run)).stderr).toContain('repository')
})
