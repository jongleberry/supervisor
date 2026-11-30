import { describe, expect, it } from 'vitest'
import { tempDir, writeTree } from './helpers/classify.js'
import { PolicyLoadError } from '../src/policy/types.js'
import { loadPolicySet } from '../src/policy/run-check.js'

const def = (outputs: string) =>
  `version: 1\ndescription: Q\nmodel: m\nprompt: P\noutputs: ${outputs}\n`
const KIND =
  '{ kind: { type: criteria, values: [docs, code] }, risk: { type: ordinal, values: [low, high] } }'
const policy = (cond: string) => `version: 1
rules:
  - purpose: p
    paths: ['**']
    verdict: { claude: comments, seats: 1 }
    override:
      - { if: '${cond}', verdict: { claude: approves, seats: 0 } }
`

async function load(cond: string, defs: Record<string, string> = {}) {
  const dir = await tempDir()
  const files: Record<string, string> = { '.claude/approvals.yml': policy(cond) }
  for (const [name, source] of Object.entries(defs)) {
    files[`.claude/classifiers/${name}/def.yml`] = source
  }
  await writeTree(dir, files)
  return loadPolicySet({ dir }, {}, dir)
}

async function refusal(cond: string, defs: Record<string, string> = {}): Promise<string> {
  const error = await load(cond, defs).then(
    () => undefined,
    (err: unknown) => err,
  )
  expect(error).toBeInstanceOf(PolicyLoadError)
  return (error as PolicyLoadError).message
}

describe('a policy that names a repo/<name> classifier', () => {
  it('is refused when the classifier folder is missing', async () => {
    expect(await refusal('repo/gone = yes')).toContain("Classifier 'repo/gone' has no folder")
  })

  it('loads when the folder holds a valid definition and the read fits it', async () => {
    const outputs = { classify: def(KIND) }
    const numeric = { classify: def('{ n: { type: numeric, min: 1, max: 3 } }') }
    await expect(load('repo/classify.kind = docs', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/classify.kind != docs', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/classify.risk >= high', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/classify.kind = error', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/classify.severity >= high', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/classify >= 2 AND repo/classify < 3', numeric)).resolves.toHaveLength(1)
    await expect(
      load('repo/classify.kind = [docs, code] AND repo/classify.risk = high', outputs),
    ).resolves.toBeTruthy()
    await expect(load('claude/code_review = pass AND pr/files_changed > 1')).resolves.toBeTruthy()
  })

  it('leaves an invalid definition, a version and inputs to policy classify', async () => {
    const outputs = { bad: 'not: [valid', ok: def('{ a: { type: criteria, values: [x] } }') }
    await expect(load('repo/bad = x', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/ok@2 = nope', outputs)).resolves.toHaveLength(1)
    await expect(load('repo/ok(file=a) = nope', outputs)).resolves.toHaveLength(1)
  })

  it('is refused when an ordering operator reads a criteria output', async () => {
    const message = await refusal('repo/classify.kind > docs', { classify: def(KIND) })
    expect(message).toContain(
      "repo/classify.kind >: Operator '>' is not valid for a criteria output",
    )
  })

  it('is refused when the name alone is read and the definition has several outputs', async () => {
    expect(await refusal('repo/classify = docs', { classify: def(KIND) })).toContain(
      'name one, as in .kind',
    )
  })

  it('is refused when it reads an output the definition lacks', async () => {
    expect(await refusal('repo/classify.other = docs', { classify: def(KIND) })).toContain(
      "no output 'other'",
    )
  })

  it('is refused when the value is not one of the output values', async () => {
    const one = { classify: def(KIND) }
    expect(await refusal('repo/classify.kind = tests', one)).toContain(
      "'tests' is not one of its values",
    )
    expect(await refusal('repo/classify.kind = [docs, tests]', one)).toContain("'tests'")
  })

  it('is refused when a numeric output is read with a value it can never meet', async () => {
    const n = { classify: def('{ n: { type: numeric, min: 1, max: 3 } }') }
    for (const cond of ['= 4', '= 0', '< 1', '<= 0', '> 3', '>= 4', '= docs']) {
      expect(await refusal(`repo/classify ${cond}`, n), cond).toContain('repo/classify')
    }
  })

  it('is refused when an output is compared to a fact', async () => {
    const n = { classify: def('{ n: { type: numeric, min: 1, max: 3 } }') }
    expect(await refusal('repo/classify = pr/files_changed', n)).toContain(
      'cannot be compared to a fact',
    )
  })

  it('lists each problem, and an output read in a rule condition counts too', async () => {
    const dir = await tempDir()
    await writeTree(dir, {
      '.claude/approvals.yml': `version: 1
rules:
  - purpose: gated
    paths: ['**']
    if: 'repo/classify.kind > docs'
    verdict: { claude: comments, seats: 1 }
    override:
      - { if: 'repo/gone = yes', verdict: { claude: approves, seats: 0 } }
`,
      '.claude/classifiers/classify/def.yml': def(KIND),
    })
    const error = await loadPolicySet({ dir }, {}, dir).catch((err: PolicyLoadError) => err)
    expect((error as PolicyLoadError).errors).toHaveLength(2)
  })

  it('reports a classifier folder that cannot be read', async () => {
    const dir = await tempDir()
    await writeTree(dir, {
      '.claude/approvals.yml': policy('repo/classify = x'),
      '.claude/classifiers': 'a file, not a folder',
    })
    await expect(loadPolicySet({ dir }, {}, dir)).rejects.toThrow('ENOTDIR')
  })
})
