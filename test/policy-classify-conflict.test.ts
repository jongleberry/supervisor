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

describe('a repo/classify named by several policy files', () => {
  it('is refused by policy check when the definitions differ', async () => {
    const dir = await tree(def('One'), def('Other'))
    const error = await loadPolicySet({ dir }, {}, dir).then(
      () => undefined,
      (err: unknown) => err,
    )
    expect(error).toBeInstanceOf(PolicyLoadError)
    expect((error as PolicyLoadError).message).toContain('repo/classify is defined differently in')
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

  it('leaves a nested definition that is itself invalid to its own report', async () => {
    const dir = await tree(def('One'), 'wrong')
    await expect(loadPolicySet({ dir }, {}, dir)).resolves.toBeDefined()
  })

  it('leaves a root definition that is itself invalid to its own report', async () => {
    const dir = await tree('wrong', def('One'))
    await expect(loadPolicySet({ dir }, {}, dir)).resolves.toBeDefined()
  })
})
