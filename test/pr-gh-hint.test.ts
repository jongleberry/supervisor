import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasGhHint, removeGhHint } from '../src/pr/gh-hint.js'
import { textContent } from './helpers/mcp.js'
import {
  callMcpTool,
  createFakeGh,
  getFieldArg,
  GH_HINT,
  okJson,
  VALID_BLOCK,
  VALID_BODY,
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const REPO = 'example-org/example-repo'
const FENCED = `${VALID_BODY}\n\n\`\`\`text\n${GH_HINT}\n\`\`\``
const CHECKS_HINT = GH_HINT.replace('this pull request to be', 'the checks of this pull request to')

let temp: string
let env: Record<string, string>

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-pr-gh-hint-'))
  env = { SUPERVISOR_CONFIG: await writePrConfig(temp, 'config.json') }
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

function fakeGh(body: string) {
  const pull = { number: 15, url: `https://github.com/${REPO}/pull/15`, nodeId: 'PR_15' }
  return createFakeGh(() => okJson({ ...pull, title: VALID_TITLE, body }))
}

describe('gh event listen hint', () => {
  it('finds the pull request and checks hints, but not a fenced or quoted one', () => {
    expect(hasGhHint(`${VALID_BODY}\n\n${GH_HINT}`)).toBe(true)
    expect(hasGhHint(CHECKS_HINT)).toBe(true)
    expect(hasGhHint(FENCED)).toBe(false)
    expect(hasGhHint(`The line \`${GH_HINT.split('\n')[0]}\` leaked.`)).toBe(false)
  })

  it('removes every hint and keeps the text around it', () => {
    expect(removeGhHint(`${GH_HINT}\n\nA\n\n${GH_HINT}\n${CHECKS_HINT}\n\n- B\n  - C`)).toBe(
      'A\n\n- B\n  - C',
    )
    expect(removeGhHint(`A\n${GH_HINT}\nB`)).toBe('A\nB')
    expect(removeGhHint(`A\r\n\r\n${GH_HINT.replaceAll('\n', '\r\n')}\r\n\r\nB`)).toBe('A\r\n\r\nB')
    expect(removeGhHint(FENCED)).toBe(FENCED)
  })

  it('fails pr_create and pr_update when the caller sends it, before any gh call', async () => {
    const body = `${VALID_BODY}\n\n${GH_HINT}`
    const common = { repository: REPO, title: VALID_TITLE, body, provenance: VALID_PROVENANCE }
    for (const [tool, args] of [
      ['pr_create', { ...common, head: 'feature' }],
      ['pr_update', { ...common, pr: 15 }],
    ] as const) {
      const gh = fakeGh('')
      const res = await callMcpTool(tool, args, { env, runProcess: gh.run })
      expect(res.isError, tool).toBe(true)
      expect(textContent(res), tool).toContain('[no-gh-hint]')
      expect(gh.calls, tool).toHaveLength(0)
    }
  })

  it('removes it from the current description when pr_update has no body', async () => {
    const gh = fakeGh(`${VALID_BODY}\n\n${GH_HINT}\n\n${VALID_BLOCK}`)
    const res = await callMcpTool(
      'pr_update',
      { repository: REPO, pr: 15, provenance: VALID_PROVENANCE },
      { env, runProcess: gh.run },
    )
    expect(res.isError).toBeFalsy()
    const patch = gh.calls.find((c) => c.args.includes('PATCH'))
    expect(getFieldArg(patch!.args, 'body')).toBe(`${VALID_BODY}\n\n${VALID_BLOCK}`)
  })
})
