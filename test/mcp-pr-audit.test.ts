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
  VALID_COMMENT,
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'
const DIFF = `diff --git a/src/legacy-widget.ts b/src/legacy-widget.ts
deleted file mode 100644
`
const MARKER = '<!-- issue-audit: keep-open #50 because unrelated: another widget -->'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-audit-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

function gh() {
  return createFakeGh((args) => {
    if (args[0] === 'issue') {
      return okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
    }
    if (args[0] === 'diff') return { code: 0, stdout: DIFF, stderr: '' }
    if (args.includes('Accept: application/vnd.github.diff')) {
      return { code: 0, stdout: DIFF, stderr: '' }
    }
    const query = getFieldArg(args, 'query')
    if (query?.includes('issue(number:')) {
      return okJson({ data: { repository: { issue: { state: 'OPEN', projectItems: {} } } } })
    }
    if (args.includes('.default_branch')) return { code: 0, stdout: 'main\n', stderr: '' }
    if (args.includes('--paginate')) return { code: 0, stdout: '', stderr: '' }
    if (args.some((a) => a.endsWith('/pulls/11') || a.endsWith('/pulls'))) {
      return okJson({ number: 11, url: 'https://example.test/pull/11', nodeId: 'PR_11' })
    }
    if (args.some((a) => a.includes('/comments'))) return okJson({ id: 1, url: 'c' })
    return okJson({ milestone: null, title: VALID_TITLE, body: VALID_BODY })
  })
}

const env = () => ({ env: { SUPERVISOR_CONFIG: configPath } })

describe('pr audit through the MCP tools', () => {
  it('pr_validate with a pr fails on an undispositioned issue and passes with a marker', async () => {
    const args = {
      repository: REPO,
      pr: 11,
      title: VALID_TITLE,
      body: VALID_BODY,
      provenanceComment: VALID_COMMENT,
    }
    const failing = await callMcpTool('pr_validate', args, { ...env(), runProcess: gh().run })
    const result = failing.structuredContent as { valid: boolean; errors: Array<{ rule: string }> }
    expect(result.valid).toBe(false)
    expect(result.errors.map((e) => e.rule)).toEqual(['issue-supersession'])
    expect(result).not.toHaveProperty('provenanceComment')
    const passing = await callMcpTool(
      'pr_validate',
      { ...args, body: `${VALID_BODY}\n\n${MARKER}` },
      { ...env(), runProcess: gh().run },
    )
    expect(passing.structuredContent).toMatchObject({ valid: true, errors: [] })
    expect(passing.structuredContent).toHaveProperty('provenanceComment')
  })

  it('pr_validate accepts structured provenance with a pr', async () => {
    const res = await callMcpTool(
      'pr_validate',
      {
        repository: REPO,
        pr: 11,
        title: VALID_TITLE,
        body: `${VALID_BODY}\n\n${MARKER}`,
        provenance: VALID_PROVENANCE,
      },
      { ...env(), runProcess: gh().run },
    )
    expect(res.structuredContent).toMatchObject({ valid: true })
  })

  it('pr_validate without a pr, or with an invalid description, makes no audit calls', async () => {
    const fake = gh()
    const args = { repository: REPO, title: '', body: VALID_BODY, provenanceComment: VALID_COMMENT }
    await callMcpTool('pr_validate', args, { ...env(), runProcess: fake.run })
    await callMcpTool('pr_validate', { ...args, pr: 11 }, { ...env(), runProcess: fake.run })
    expect(fake.calls).toHaveLength(0)
  })

  it('pr_validate returns warnings and advisories without failing', async () => {
    const run = createFakeGh((args) => {
      if (args.includes('Accept: application/vnd.github.diff'))
        return { code: 1, stdout: '', stderr: 'x' }
      if (args.includes('--paginate')) return { code: 0, stdout: '', stderr: '' }
      return { code: 1, stdout: '', stderr: 'insufficient_scopes' }
    }).run
    const res = await callMcpTool(
      'pr_validate',
      {
        repository: REPO,
        pr: 11,
        title: VALID_TITLE,
        body: `${VALID_BODY}\nCloses #3`,
        provenanceComment: VALID_COMMENT,
      },
      { ...env(), runProcess: run },
    )
    expect(res.structuredContent).toMatchObject({
      valid: true,
      advisories: [expect.stringContaining('Project completion audit skipped')],
      warnings: [
        expect.stringContaining('oversized unified PR diff'),
        expect.stringContaining('Closing issue example-org/example-repo#3 could not be read'),
      ],
    })
  })

  it('pr_update fails on an undispositioned issue and succeeds once it has a marker', async () => {
    const base = { repository: REPO, pr: 11, provenance: VALID_PROVENANCE, title: VALID_TITLE }
    const failing = await callMcpTool(
      'pr_update',
      { ...base, body: VALID_BODY },
      { ...env(), runProcess: gh().run },
    )
    expect(failing.isError).toBe(true)
    expect(textContent(failing)).toContain('[issue-supersession] #50 ("Add legacyWidget")')
    const fake = gh()
    const passing = await callMcpTool(
      'pr_update',
      { ...base, body: `${VALID_BODY}\n\n${MARKER}` },
      { ...env(), runProcess: fake.run },
    )
    expect(passing.isError).toBeFalsy()
    expect(passing.structuredContent).not.toHaveProperty('advisories')
  })

  it('pr_update reports audit warnings next to a successful write', async () => {
    const run = createFakeGh((args) => {
      if (args.includes('Accept: application/vnd.github.diff'))
        return { code: 1, stdout: '', stderr: 'x' }
      if (args.includes('--paginate') && args.includes('repos/' + REPO + '/pulls/11/files')) {
        return { code: 0, stdout: '', stderr: '' }
      }
      if (args.includes('--paginate')) return { code: 0, stdout: '', stderr: '' }
      return okJson({
        number: 11,
        url: 'u',
        nodeId: 'n',
        id: 1,
        title: VALID_TITLE,
        body: VALID_BODY,
      })
    }).run
    const res = await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 11, provenance: VALID_PROVENANCE },
      { ...env(), runProcess: run },
    )
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toHaveProperty('warnings')
  })

  it('pr_create prints the advisory hint and never blocks', async () => {
    const res = await callMcpTool(
      'pr_create',
      {
        repository: REPO,
        head: 'topic',
        title: VALID_TITLE,
        body: VALID_BODY,
        provenance: VALID_PROVENANCE,
      },
      { ...env(), cwd: temp, runProcess: gh().run },
    )
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({
      advisories: [
        expect.stringContaining('Advisory: found potentially related open issues'),
        '  #50: Add legacyWidget',
      ],
    })
  })
})
