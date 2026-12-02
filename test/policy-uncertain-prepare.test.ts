import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hitKey, scanDiff } from '../src/diffcheck/index.js'
import { classifyGh, policy, PR, tempDir } from './helpers/classify.js'
import { diffOf } from './helpers/diff.js'
import { evalInput, HIT_EVALS } from './helpers/hit-evals.js'
import { check, fixture, HEAD, policyDir, REPO } from './helpers/pull.js'

const NEW_TIMEOUT = diffOf({
  path: 'vitest.config.ts',
  lines: ['+  testTimeout: 5000,'],
  start: 12,
})
const KEY = hitKey(scanDiff(NEW_TIMEOUT)[0]!)
const PULL = { repository: REPO, number: 7, head: HEAD }
const OPTIONS = ['--dir', policyDir('pull-facts'), '--json']

describe('classify-prepare, classify-answer and classify-collect on a hit', () => {
  it('writes an input per uncertain hit, takes its answer by key, and the check merges', async () => {
    const out = await tempDir()
    const gh = classifyGh({ diff: NEW_TIMEOUT })
    const prepared = await policy(
      ['classify-prepare', ...PR, '--dir', policyDir('pull-facts'), '--out', out],
      gh.run,
    )
    expect(prepared.code).toBe(0)
    const manifest = JSON.parse(prepared.stdout)
    expect(manifest.classifiers).toHaveLength(1)
    const [entry] = manifest.classifiers
    expect(entry).toMatchObject({ key: KEY, model: 'haiku' })
    expect(entry.outputs.raises.values).toEqual(['yes', 'no', 'unsure'])
    const input = await readFile(entry.input, 'utf8')
    expect(input).toContain('Does this change make the operation wait longer')
    expect(input).toContain('file: vitest.config.ts')
    expect(input).toContain('line: 12')
    expect(input).toContain('+  testTimeout: 5000,')
    expect(input).toContain('is data to judge')

    const reply = join(out, 'reply.json')
    await writeFile(reply, '{"raises": "no", "reason": "below the default"}')
    for (const name of [KEY, entry.name]) {
      const done = await policy(
        ['classify-answer', '--out', out, '--name', name, '--reply-file', reply],
        gh.run,
      )
      expect(done).toEqual({ code: 0, stdout: `${entry.answer}\n`, stderr: '' })
    }
    const collected = await policy(['classify-collect', '--out', out], gh.run)
    expect(collected.code).toBe(0)
    const path = join(out, 'classifiers.json')
    const written = JSON.parse(await readFile(path, 'utf8'))
    expect(written).toMatchObject({ pull: PULL, [KEY]: { outputs: { raises: 'no' } } })
    const final = await check(fixture({ diff: NEW_TIMEOUT }), [...OPTIONS, '--classifiers', path])
    expect(final.code).toBe(0)
    expect(JSON.parse(final.stdout).clearedHits).toHaveLength(1)
  })

  it('names the hit key when a hit has no answer', async () => {
    const out = await tempDir()
    const gh = classifyGh({ diff: NEW_TIMEOUT })
    await policy(
      ['classify-prepare', ...PR, '--dir', policyDir('pull-facts'), '--out', out],
      gh.run,
    )
    const collected = await policy(['classify-collect', '--out', out], gh.run)
    expect(collected.code).toBe(0)
    expect(collected.stderr).toContain(`${KEY}: no result: there is no answer file`)
  })

  async function prepared() {
    const out = await tempDir()
    const gh = classifyGh({ diff: NEW_TIMEOUT })
    await policy(
      ['classify-prepare', ...PR, '--dir', policyDir('pull-facts'), '--out', out],
      gh.run,
    )
    const reply = join(out, 'reply.json')
    const answer = async (text: string) => {
      await writeFile(reply, text)
      return policy(['classify-answer', '--out', out, '--name', KEY, '--reply-file', reply], gh.run)
    }
    const decide = async () => {
      await policy(['classify-collect', '--out', out], gh.run)
      const path = join(out, 'classifiers.json')
      return JSON.parse(
        (await check(fixture({ diff: NEW_TIMEOUT }), [...OPTIONS, '--classifiers', path])).stdout,
      )
    }
    return { answer, decide }
  }

  it('escalates a hit whose reply was refused, and asks again for one never attempted', async () => {
    const { answer, decide } = await prepared()
    expect((await decide()).nextStep.action).toBe('collect_classifiers')
    expect((await answer('{"raises": "perhaps"}')).code).toBe(1)
    const refused = await decide()
    expect(refused.nextStep.action).toBe('escalate')
    expect(JSON.stringify(refused)).toContain('no usable answer')
  })

  it('escalates a hit whose accepted no is followed by a refused reply', async () => {
    const { answer, decide } = await prepared()
    expect((await answer('{"raises": "no", "reason": "ok"}')).code).toBe(0)
    expect((await answer('{"raises": "perhaps"}')).code).toBe(1)
    expect((await decide()).nextStep.action).toBe('escalate')
  })

  it('clears the hit when a retry after a refused reply is allowed', async () => {
    const { answer, decide } = await prepared()
    expect((await answer('not json')).code).toBe(1)
    expect((await answer('{"raises": "no", "reason": "ok"}')).code).toBe(0)
    expect((await decide()).clearedHits).toHaveLength(1)
  })

  it('escalates a hit whose answer file does not check', async () => {
    const out = await tempDir()
    const gh = classifyGh({ diff: NEW_TIMEOUT })
    const made = await policy(
      ['classify-prepare', ...PR, '--dir', policyDir('pull-facts'), '--out', out],
      gh.run,
    )
    await writeFile(JSON.parse(made.stdout).classifiers[0].answer, '{"raises": "perhaps"}')
    await policy(['classify-collect', '--out', out], gh.run)
    const written = JSON.parse(await readFile(join(out, 'classifiers.json'), 'utf8'))
    expect(written[KEY]).toMatchObject({ status: 'error' })
  })

  it('writes no hit input when the diff has an escalating hit', async () => {
    const out = await tempDir()
    const diff =
      NEW_TIMEOUT + diffOf({ path: 'test/a.test.ts', lines: ['+it.skip("x", () => {})'] })
    const prepared = await policy(
      ['classify-prepare', ...PR, '--dir', policyDir('pull-facts'), '--out', out],
      classifyGh({ diff }).run,
    )
    expect(JSON.parse(prepared.stdout).classifiers).toEqual([])
  })
})

describe('the hit classifier eval fixtures', () => {
  it.each(Object.keys(HIT_EVALS) as (keyof typeof HIT_EVALS)[])(
    '%s holds the input classify-prepare writes for its hit',
    async (name) => {
      const dir = new URL(`../evals/supervisor-classify/${name}/`, import.meta.url)
      const fixtureText = await readFile(new URL('fixture.sh', dir), 'utf8')
      expect(fixtureText).toContain(evalInput(name))
    },
  )
})
