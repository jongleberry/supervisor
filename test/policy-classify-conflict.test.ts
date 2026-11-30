import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyGh, policy, PR, tempDir, writeTree } from './helpers/classify.js'
import { PolicyLoadError } from '../src/policy/types.js'
import { loadPolicySet } from '../src/policy/run-check.js'

const rule = `version: 1
rules:
  - purpose: p
    paths: ['**']
    verdict: { claude: comments, seats: 1 }
    override:
      - { if: 'repo/classify = merge', verdict: { claude: approves, seats: 0 } }
      - { if: 'repo/classify = needs-human', verdict: { claude: comments, seats: 1 } }
`
const def = (prompt: string) =>
  `version: 1\ndescription: Q\nmodel: m\nprompt: ${prompt}\noutputs: { outcome: { type: criteria, values: [merge, needs-human] } }\n`

/** A root policy and a nested one, each with its own `repo/classify` definition. */
async function tree(root: string, nested: string): Promise<string> {
  const dir = await tempDir()
  await writeTree(dir, {
    '.claude/approvals.yml': rule,
    '.claude/classifiers/classify/def.yml': root,
    'packages/app/.claude/approvals.yml': rule,
    'packages/app/.claude/classifiers/classify/def.yml': nested,
  })
  return dir
}

async function refusal(dir: string): Promise<string> {
  const error = await loadPolicySet({ dir }, {}, dir).then(
    () => undefined,
    (err: unknown) => err,
  )
  expect(error).toBeInstanceOf(PolicyLoadError)
  return (error as PolicyLoadError).message
}

describe('a repo/classify named by several policy files', () => {
  it('is refused by policy check when the definitions differ', async () => {
    const dir = await tree(def('One'), def('Other'))
    expect(await refusal(dir)).toContain('repo/classify is defined differently in')
  })

  it('loads when the definitions are the same', async () => {
    const dir = await tree(def('One'), def('One'))
    await expect(loadPolicySet({ dir }, {}, dir)).resolves.toBeDefined()
  })

  it('is refused by classify-prepare too', async () => {
    const dir = await tree(def('One'), def('Other'))
    const out = await tempDir()
    const result = await policy(
      ['classify-prepare', ...PR, '--dir', dir, '--out', out],
      classifyGh().run,
    )
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('repo/classify is defined differently in')
  })

  it('is refused naming the folder when a nested definition is invalid', async () => {
    const dir = await tree(def('One'), 'wrong')
    const message = await refusal(dir)
    expect(message).toContain('has no valid definition in')
    expect(message).toContain('packages/app/.claude/classifiers/classify')
  })

  it('is refused naming the folder when a nested definition is missing', async () => {
    const dir = await tree(def('One'), def('One'))
    await rm(join(dir, 'packages/app/.claude/classifiers/classify/def.yml'))
    const message = await refusal(dir)
    expect(message).toContain('has no valid definition in')
    expect(message).toContain('packages/app/.claude/classifiers/classify')
  })

  it('is refused when the root definition is invalid', async () => {
    const dir = await tree('wrong', def('One'))
    expect(await refusal(dir)).toContain('has no valid definition in')
  })
})
