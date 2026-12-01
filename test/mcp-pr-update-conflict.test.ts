import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { textContent } from './helpers/mcp.js'
import {
  callMcpTool,
  createFakeGh,
  okJson,
  VALID_BLOCK,
  VALID_BODY,
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'
const PULL = { number: 20, url: `https://github.com/${REPO}/pull/20`, nodeId: 'PR_20' }

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-update-conflict-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

/** A fake gh whose pull request body is `bodies[n]` on the n-th read (the last one repeats). */
function fakeWithReads(bodies: string[]) {
  let reads = 0
  return createFakeGh((args) => {
    if (args.includes('PATCH')) return okJson(PULL)
    if (args.includes(`repos/${REPO}/pulls/20`)) {
      const body = bodies[Math.min(reads++, bodies.length - 1)]!
      return okJson({ ...PULL, title: VALID_TITLE, body })
    }
    return okJson({})
  })
}

const update = (gh: ReturnType<typeof fakeWithReads>) =>
  callMcpTool(
    'pr_update',
    { repository: REPO, pr: 20, title: 'Better title', provenance: VALID_PROVENANCE },
    { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
  )

describe('MCP pr_update when it reads the description', () => {
  it('fails with a conflict, and writes nothing, when the description changed since the read', async () => {
    const gh = fakeWithReads([VALID_BODY, `${VALID_BODY}\n\nSomeone edited this.`])
    const res = await update(gh)
    expect(res.isError).toBe(true)
    expect(res.structuredContent).toEqual({ code: 'conflict' })
    expect(textContent(res)).toContain('changed since it was read; retry')
    expect(gh.calls.some((c) => c.args.includes('PATCH'))).toBe(false)
  })

  it('writes when the re-read matches the first read', async () => {
    const gh = fakeWithReads([VALID_BODY])
    const res = await update(gh)
    expect(res.isError).toBeFalsy()
    expect(gh.calls.filter((c) => c.args.includes('PATCH'))).toHaveLength(1)
  })

  it('does not re-read a body the caller supplied', async () => {
    const gh = fakeWithReads([VALID_BODY])
    const res = await callMcpTool(
      'pr_update',
      {
        repository: REPO,
        pr: 20,
        title: 'Better title',
        body: `${VALID_BODY}\n\n${VALID_BLOCK}`,
        provenance: VALID_PROVENANCE,
      },
      { env: { SUPERVISOR_CONFIG: configPath }, runProcess: gh.run },
    )
    expect(res.isError).toBeFalsy()
    expect(
      gh.calls.filter(
        (c) =>
          c.args.includes(`repos/${REPO}/pulls/20`) &&
          !c.args.includes('PATCH') &&
          !c.args.includes('-H'),
      ),
    ).toHaveLength(0)
  })
})
