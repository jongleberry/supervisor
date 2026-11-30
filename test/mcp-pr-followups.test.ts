import { writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  callMcpTool,
  createFakeGh,
  okJson,
  VALID_BODY,
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'
import { M, milestoneIssue, REPO, siblings, world } from './helpers/pr-audit.js'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-followups-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

describe('pr_create when the advisory cannot be set up', () => {
  it('returns the written PR with a warning, not pr-partially-written', async () => {
    const breaking = await writePrConfig(temp, 'breaking.json')
    const gh = createFakeGh((args) => {
      if (args.includes(`repos/${REPO}/pulls`)) {
        return okJson({ number: 42, url: `https://github.com/${REPO}/pull/42`, nodeId: 'PR_42' })
      }
      if (args.includes(`repos/${REPO}/issues/42/comments`)) {
        // The config breaks after the PR is written, so the route parser cannot load.
        writeFileSync(breaking, '{ not json')
        return okJson({ id: 700, url: `https://github.com/${REPO}/pull/42#issuecomment-700` })
      }
      return okJson({})
    })
    const res = await callMcpTool(
      'pr_create',
      {
        repository: REPO,
        head: 'pr-tools',
        base: 'main',
        title: VALID_TITLE,
        body: VALID_BODY,
        provenance: VALID_PROVENANCE,
      },
      { env: { SUPERVISOR_CONFIG: breaking }, runProcess: gh.run },
    )
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({
      pr: 42,
      warnings: [expect.stringContaining('The supersession advisory was skipped')],
    })
  })
})

describe('pr_update with a blocking audit error', () => {
  it('still returns the audit warnings', async () => {
    const gh = world({
      issues: { '17': milestoneIssue('OPEN', M) },
      milestone: siblings(3),
    })
    const res = await callMcpTool(
      'pr_update',
      {
        repository: REPO,
        pr: 11,
        title: VALID_TITLE,
        body: `${VALID_BODY}\n\nCloses #17`,
        provenance: VALID_PROVENANCE,
      },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
    )
    expect(res.isError).toBe(true)
    expect(res.structuredContent).toMatchObject({
      code: 'validation-failed',
      warnings: [expect.stringContaining('Supersession search failed')],
    })
  })
})
