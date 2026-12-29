import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { hitInputText, hitKey, scanDiff } from '../src/diffcheck/index.js'
import { diffFindings } from '../src/policy/facts-diff.js'
import { classifyGh, policy, PR, tempDir } from './helpers/classify.js'
import { diffOf } from './helpers/diff.js'
import { cleanupLoops } from './helpers/loop.js'
import { policyLoop, record } from './helpers/merge-record.js'
import { check, fixture, policyDir } from './helpers/pull.js'
import { longRemoval, removals } from './helpers/removals.js'

afterEach(cleanupLoops)
const dir = ['--dir', policyDir('pull-facts')]

it.each([
  ['long-far', '{"covered":"yes"}', true],
  ['long-weaker', '{"covered":"no"}', false],
  ['rename', '{"covered":"yes"}', true],
  ['move', '{"covered":"yes"}', true],
  ['feature', '{"covered":"yes"}', true],
  ['weaker', '{"covered":"no"}', false],
  ['claim', '{"covered":"unsure"}', false],
  ['absent', undefined, false],
  ['absent', 'invalid', false],
] as const)('checks %s with %s through collection and recording', async (name, answer, clears) => {
  const diff =
    name === 'long-far' || name === 'long-weaker'
      ? longRemoval(name === 'long-weaker')
      : removals[name]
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
  const cwd = await tempDir()
  execFileSync('bash', [fileURLToPath(fixturePath)], { cwd })
  expect(await readFile(join(cwd, 'input.md'), 'utf8')).toBe(input)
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

it('keeps the entire 100,000-character patch and refuses one character more', () => {
  const base =
    removals.rename +
    diffOf({
      path: 'src/cart.ts',
      lines: [...Array<string>(100).fill('+' + 'a'.repeat(990)), '+end'],
    })
  const diff = base.replace('+end', '+' + 'z'.repeat(100_000 - base.length) + 'end')
  expect(diff).toHaveLength(100_000)
  const hits = diffFindings(diff).uncertain
  expect(hits).toHaveLength(1)
  expect(hitInputText(hits[0]!)).toContain(diff)
  expect(JSON.stringify(hits)).not.toContain('z'.repeat(200))
  expect(diffFindings(diff.replace('end\n', 'ends\n'))).toMatchObject({
    uncertain: [],
    blockers: [expect.stringContaining('removes a test')],
  })
})

it('masks secrets in both the target and patch without overriding the secret check', () => {
  const secret = 'password = "example-placeholder"'
  const diff = diffOf({
    path: 'test/a.ts',
    lines: [`-it('old', () => { ${secret} })`, ' ' + secret],
  })
  const input = hitInputText(diffFindings(diff).uncertain[0]!)
  expect(input).not.toContain('example-placeholder')
  expect(input.match(/\[redacted\]/g)).toHaveLength(3)
  const added = diffOf({ path: 'src/code.ts', lines: ['+' + secret] })
  expect(diffFindings(diff + added)).toMatchObject({
    uncertain: [],
    blockers: [expect.stringContaining('always-human')],
  })
})

it('identifies each removed opener by old path and line in a shared patch', () => {
  const first = "-it('" + 'a'.repeat(300) + "', () => expect(foo()).toBe(3))"
  const second = "-it('second', () => expect(bar()).toBe(5))"
  const diff = diffOf({
    path: 'test/new.ts',
    from: 'test/old.ts',
    status: 'renamed',
    lines: [first, second],
  })
  const hits = diffFindings(diff).uncertain
  expect(hits.map(hitInputText)).toEqual(
    [first, second].map(
      (text, i) =>
        `Target file (old path): test/old.ts\nRemoved test at old line ${i + 1}: ${text}\n${diff}`,
    ),
  )
  expect(new Set(hits.map(hitKey)).size).toBe(2)
})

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

it.each([
  ['-BEGIN', '-exampleKeyBody', ' exampleKeyTail', ' END'],
  [' BEGIN', '-exampleKeyBody', ' exampleKeyTail'],
  ['-exampleKeyBody', ' exampleKeyTail', '-END'],
  ['-' + 'exampleKeyBody'.repeat(5)],
])('masks private key material and preserves patch rows (%#)', (...rows) => {
  const lines = rows.map((line) =>
    line.replace(/BEGIN|END/, (word) => '-----' + word + ' PRIVATE KEY-----'),
  )
  const diff = removals.rename + diffOf({ path: 'src/config.ts', lines })
  const input = hitInputText(diffFindings(diff).uncertain[0]!)
  expect(input).not.toMatch(/exampleKey|PRIVATE KEY/)
  expect(input).toContain(lines.map((line) => line[0] + '[redacted]').join('\n'))
})

it('masks inline key material in the target as well as the patch', () => {
  const marker = '-----BEGIN ' + 'PRIVATE KEY-----'
  const diff = diffOf({
    path: 'test/a.ts',
    lines: [`-it('old', () => use("${marker}exampleKeyBody"))`],
  })
  const hit = diffFindings(diff).uncertain[0]!
  expect(hit.text).not.toContain('exampleKeyBody')
  const input = hitInputText(hit)
  expect(input).not.toContain('exampleKeyBody')
  expect(input).toContain('Removed test at old line 1: -[redacted]')
})

it('keeps hunk positions when a masked block spans hunks', () => {
  const diff =
    removals.rename +
    diffOf({
      path: 'src/config.ts',
      lines: ['-hostKey = "-----BEGIN ' + 'PRIVATE KEY-----', ' exampleKeyBody'],
    }) +
    '@@ -20,2 +19,1 @@ ctx\n exampleKeyTail\n------END ' +
    'PRIVATE KEY-----\n'
  const input = hitInputText(diffFindings(diff).uncertain[0]!)
  expect(input).toContain(' [redacted]\n@@ -20,2 +19,1 @@ ctx\n [redacted]\n-[redacted]')
  expect(input).not.toContain('exampleKey')
})
