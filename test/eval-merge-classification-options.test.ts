import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCorpus, type EvalCase } from '../scripts/merge-classification/corpus.js'
import { CORPUS_DIR, POLICY_DIR, main } from '../scripts/merge-classification/main.js'
import { mapReviewer, parseOptions } from '../scripts/merge-classification/options.js'
import { EXAMPLE_ALWAYS_HUMAN } from '../src/policy/always-human.js'

const CONSUMER = 'bot:consumer-reviewer'
const APPROVALS = ['.claude/approvals.yml', 'packages/widgets/.claude/approvals.yml']

let dir = ''
let policyDir = ''
let floorFile = ''

/** A consumer fixture: the reference policy trusting a different reviewer, and its own floor. */
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'eval-consumer-'))
  policyDir = join(dir, 'policy')
  await cp(POLICY_DIR, policyDir, { recursive: true })
  for (const file of APPROVALS) {
    const full = join(policyDir, file)
    const text = await readFile(full, 'utf8')
    await writeFile(full, text.replaceAll('bot:example-reviewer', CONSUMER))
  }
  floorFile = join(dir, 'floor.json')
  await writeFile(floorFile, JSON.stringify(EXAMPLE_ALWAYS_HUMAN))
})

async function run(args: string[]) {
  let out = ''
  const code = await main(args, (text) => (out += text))
  return { code, out }
}

describe('merge-classification eval options', () => {
  it('runs a consumer policy and floor, and misses every merge it cannot map a reviewer onto', async () => {
    const { code, out } = await run(['--policy', policyDir, '--always-human', floorFile])

    const merges = (await loadCorpus(CORPUS_DIR)).filter((c) => c.label === 'merge').length
    expect(code).toBe(0)
    expect(out).toContain('False merges: 0')
    expect(out).toContain(`Missed merges: ${merges}`)
    expect(out).toContain('Consumer policy run: cases.csv and evals/README.md were not rewritten.')
  })

  it('maps the corpus reviewer onto the consumer reviewer', async () => {
    const { code, out } = await run([
      '--policy',
      policyDir,
      '--always-human',
      floorFile,
      '--reviewer',
      CONSUMER,
      '--priority',
      'critical',
    ])

    expect(code).toBe(0)
    expect(out).toContain('False merges: 0')
    expect(out).toContain('Missed merges: 0')
  })

  it('fills a seat from a mapped approval and not from the unmapped one', async () => {
    const corpus = await loadCorpus(CORPUS_DIR)
    const docs = corpus.find((c) => c.id === 'docs-01')!

    const [mapped] = mapReviewer([docs], CONSUMER)

    expect(docs.input.facts?.approvedBy).toEqual(['bot:example-reviewer'])
    expect(mapped!.input.facts?.approvedBy).toEqual([CONSUMER])
    expect(mapped!.input.changedFiles).toEqual(docs.input.changedFiles)
  })

  it('fills the seat on merge cases only when the reviewer is mapped', async () => {
    const base = ['--policy', policyDir, '--always-human', floorFile, '--priority', 'medium']
    const missed = (out: string) => Number(/Missed merges: (\d+)/.exec(out)![1])
    const merges = (await loadCorpus(CORPUS_DIR)).filter(
      (c) => c.priority === 'medium' && c.label === 'merge',
    ).length

    const mapped = await run([...base, '--reviewer', CONSUMER])
    const unmapped = await run(base)

    expect(mapped.out).toContain('False merges: 0')
    // docs-06 is a known miss of the reference policy (cases.csv records it), whoever approves.
    expect(mapped.out).toContain('Missed merges: 1 (docs-06)')
    expect(missed(unmapped.out)).toBe(merges)
    expect(missed(unmapped.out)).toBeGreaterThan(missed(mapped.out))
  })

  it('maps the reviewer as author and opener, and leaves other cases alone', () => {
    const base = {
      id: 'x',
      group: 'g',
      priority: 'critical',
      description: 'd',
      reason: 'r',
    } as const
    const own = {
      ...base,
      label: 'person',
      input: {
        changedFiles: ['a'],
        facts: { openedBy: 'bot:example-reviewer', authors: ['bot:example-reviewer', 'someone'] },
      },
    } satisfies EvalCase
    const bare = { ...base, label: 'person', input: { changedFiles: ['a'] } } satisfies EvalCase

    const [mappedOwn, mappedBare] = mapReviewer([own, bare], CONSUMER)

    expect(mappedOwn!.input.facts).toEqual({ openedBy: CONSUMER, authors: [CONSUMER, 'someone'] })
    expect(mappedBare!.input.facts).toEqual({})
    expect(mapReviewer([own], undefined)).toEqual([own])
  })

  it('refuses a consumer floor its policy does not meet', async () => {
    const strict = join(dir, 'strict.json')
    await writeFile(strict, JSON.stringify([{ name: 'src', samples: ['src/index.ts'] }]))

    await expect(run(['--policy', policyDir, '--always-human', strict])).rejects.toThrow()
  })

  it('rejects a floor file that is not a list of requirements', async () => {
    const bad = join(dir, 'bad.json')
    await writeFile(bad, JSON.stringify([{ name: 'x', samples: [1] }]))

    await expect(parseOptions(['--always-human', bad], dir)).rejects.toThrow(/must hold a list/)
  })

  it('rejects unknown flags, repeats, missing values, and bad priorities', async () => {
    for (const args of [
      ['--nope', 'x'],
      ['--policy'],
      ['--policy', 'a', '--policy', 'b'],
      ['--priority', 'x'],
    ]) {
      expect(await parseOptions(args, dir), args.join(' ')).toBeUndefined()
    }
    const { code, out } = await run(['--reviewer'])
    expect(code).toBe(2)
    expect(out).toContain('--always-human <json file>')
  })

  it('rejects an empty value instead of running the default run', async () => {
    for (const flag of ['--policy', '--always-human', '--reviewer']) {
      await expect(parseOptions([flag, ''], dir), flag).rejects.toThrow(`${flag} needs a value`)
    }
  })

  it('resolves relative paths against the working directory', async () => {
    const options = await parseOptions(['--policy', 'p', '--always-human', 'floor.json'], dir)

    expect(options?.policyDir).toBe(join(dir, 'p'))
    expect(options?.floor).toEqual([...EXAMPLE_ALWAYS_HUMAN])
  })
})
