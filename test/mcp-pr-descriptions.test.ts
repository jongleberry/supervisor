import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PR_CREATE_TOOL, PR_UPDATE_TOOL, PR_VALIDATE_TOOL } from '../src/mcp/pr-tools.js'
import { callMcpTool, VALID_PROVENANCE, writePrConfig } from './helpers/pr.js'

let temp: string
let env: Record<string, string>

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-mcp-pr-descriptions-'))
  env = { SUPERVISOR_CONFIG: await writePrConfig(temp, 'config.json') }
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

async function failedRules(title: string, sections: string[]): Promise<string[]> {
  const result = await callMcpTool(
    'pr_validate',
    {
      repository: 'example-org/example-repo',
      title,
      body: sections.map((section) => `${section}\n\nText.`).join('\n\n'),
      provenance: VALID_PROVENANCE,
    },
    { env },
  )
  const { errors } = result.structuredContent as { errors: Array<{ rule: string }> }
  return errors.map(({ rule }) => rule)
}

describe('pull request tool descriptions', () => {
  it.each([PR_CREATE_TOOL, PR_UPDATE_TOOL, PR_VALIDATE_TOOL])(
    'let a first $name call pass, stating the exact title limit and sections',
    async (tool) => {
      const properties = tool.inputSchema.properties as Record<string, { description: string }>
      const limit = Number(/at most (\d+) characters/.exec(properties.title!.description)![1])
      const sections = properties.body!.description.match(/## \w+/g)!

      expect(await failedRules('x'.repeat(limit), sections)).toEqual([])
      expect(await failedRules('x'.repeat(limit + 1), sections)).toEqual(['title-length'])
      expect(await failedRules('x', [])).toHaveLength(sections.length)
    },
  )
})
