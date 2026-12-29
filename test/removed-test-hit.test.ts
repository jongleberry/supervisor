import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { hitKey, scanDiff } from '../src/diffcheck/index.js'
import { diffFindings } from '../src/policy/facts-diff.js'
import { classifyGh, policy, PR, tempDir } from './helpers/classify.js'
import { diffOf } from './helpers/diff.js'
import { cleanupLoops } from './helpers/loop.js'
import { policyLoop, record } from './helpers/merge-record.js'
import { check, fixture, policyDir } from './helpers/pull.js'
import { removals } from './helpers/removals.js'

afterEach(cleanupLoops)
const dir = ['--dir', policyDir('pull-facts')]

it.each([
  ['rename', '{"covered":"yes"}', true],
  ['move', '{"covered":"yes"}', true],
  ['feature', '{"covered":"yes"}', true],
  ['weaker', '{"covered":"no"}', false],
  ['claim', '{"covered":"unsure"}', false],
  ['absent', undefined, false],
  ['absent', 'invalid', false],
] as const)('checks %s with %s through collection and recording', async (name, answer, clears) => {
  const diff = removals[name]
  const out = await tempDir()
  const { run } = classifyGh({ diff })
  const prepared = await policy(['classify-prepare', ...PR, ...dir, '--out', out], run)
  const entries = JSON.parse(prepared.stdout).classifiers
  expect(entries).toHaveLength(1)
  const [entry] = entries
  expect(entry.key).toMatch(/^supervisor\/removed-test-hit#[a-f0-9]{12}$/)
  expect(entry.model).toBe('haiku')
  const input = await readFile(entry.input, 'utf8')
  expect(input).toContain(diff)
  const fixturePath = new URL(
    `../evals/supervisor-classify/removed-test-${name}/fixture.sh`,
    import.meta.url,
  )
  expect(await readFile(fixturePath, 'utf8')).toContain(input)
  if (answer) {
    const reply = join(out, 'reply')
    await writeFile(reply, answer)
    const result = await policy(
      ['classify-answer', '--out', out, '--name', entry.name, '--reply-file', reply],
      run,
    )
    expect(result.code).toBe(answer === 'invalid' ? 1 : 0)
  }
  const collected = await policy(['classify-collect', '--out', out], run)
  expect(collected.code).toBe(0)
  const flags = ['--classifiers', collected.stdout.trim()]
  const decision = await check(fixture({ diff }), [...dir, '--json', ...flags])
  expect(JSON.parse(decision.stdout).nextStep.action).toBe(clears ? 'merge' : 'escalate')
  const loop = await policyLoop()
  expect((await record(loop, fixture({ diff }), flags)).code).toBe(clears ? 0 : 1)
  if (clears) expect((await loop.state()).mergeRecords[0].clearedHits[0].key).toBe(entry.key)
})

it('binds a removal to the evidence and requires the pull head', async () => {
  const key = hitKey(scanDiff(removals.rename)[0]!)
  expect(key).not.toBe(hitKey(scanDiff(removals.weaker)[0]!))
  const file = join(await tempDir(), 'results.json')
  await writeFile(
    file,
    JSON.stringify({ [key]: { status: 'complete', outputs: { covered: 'yes' } } }),
  )
  const result = await check(fixture({ diff: removals.rename }), [...dir, '--classifiers', file])
  expect(result.stderr).toContain("need 'pull'")
})

it.each(['x'.repeat(201), 'x\n'.repeat(800).trim(), 'password = "example-placeholder"'])(
  'blocks evidence that cannot be shown whole (%#)',
  (text) => {
    const diff =
      removals.rename +
      diffOf({
        path: 'src/cart.ts',
        lines: text
          .split('\n')
          .map((line) => ' ' + line)
          .concat('+ok'),
      })
    expect(diffFindings(diff)).toMatchObject({
      uncertain: [],
      blockers: [expect.stringContaining('removes a test')],
    })
  },
)

it('does not count an exact move as a replacement for a different deleted test', () => {
  const diff = diffOf(
    {
      path: 'test/old.ts',
      status: 'deleted',
      lines: ["-it('lost', () => expect(total()).toBe(1))"],
    },
    { path: 'test/a.ts', lines: ["-it('moved', () => {})"] },
    { path: 'test/b.ts', lines: ["+it('moved', () => {})"] },
  )
  expect(diffFindings(diff)).toMatchObject({
    uncertain: [],
    blockers: [expect.stringContaining('test/old.ts')],
  })
})
