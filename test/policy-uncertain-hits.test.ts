import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hitKey, scanDiff } from '../src/diffcheck/index.js'
import { tempDir } from './helpers/classify.js'
import { diffOf } from './helpers/diff.js'
import { check, fixture, HEAD, OLD_HEAD, policyDir, REPO } from './helpers/pull.js'

const NEW_TIMEOUT = diffOf({
  path: 'vitest.config.ts',
  lines: ['+  testTimeout: 5000,'],
  start: 12,
})
const KEY = hitKey(scanDiff(NEW_TIMEOUT)[0]!)
const PULL = { repository: REPO, number: 7, head: HEAD }
const OPTIONS = ['--dir', policyDir('pull-facts'), '--json']

const answer = (raises: unknown) => ({ status: 'complete', outputs: { raises } })

async function run(diff: string, classifiers?: Record<string, unknown>, options = OPTIONS) {
  const args = [...options]
  if (classifiers) {
    const file = join(await tempDir(), 'classifiers.json')
    await writeFile(file, JSON.stringify(classifiers))
    args.push('--classifiers', file)
  }
  const result = await check(fixture({ diff }), args)
  return { ...result, json: result.stdout.startsWith('{') ? JSON.parse(result.stdout) : undefined }
}

describe('the policy check on an uncertain diff hit', () => {
  it('asks for the hit answer, keeps no blocker and reports the hit', async () => {
    const { code, json } = await run(NEW_TIMEOUT)
    expect(code).toBe(1)
    expect(json.blockers).toEqual([])
    expect(json.policyNextStep).toEqual({ action: 'merge' })
    expect(json.nextStep).toEqual({ action: 'collect_classifiers', missing: [KEY] })
    expect(json.uncertainHits).toEqual([
      {
        key: KEY,
        rule: 'raises a timeout',
        file: 'vitest.config.ts',
        line: 12,
        text: '+testTimeout: 5000, (was: none)',
      },
    ])
    expect(json.clearedHits).toEqual([])
  })

  it('prints the key in the text output', async () => {
    const { stdout } = await run(NEW_TIMEOUT, undefined, ['--dir', policyDir('pull-facts')])
    expect(stdout).toContain(`collect classifier results (${KEY})`)
  })

  it('asks nothing when an escalating hit is also in the diff', async () => {
    const both =
      NEW_TIMEOUT + diffOf({ path: 'test/a.test.ts', lines: ['+it.skip("x", () => {})'] })
    const { json } = await run(both)
    expect(json.nextStep.action).toBe('escalate')
    expect(json.blockers).toHaveLength(1)
    expect(json.blockers[0]).toContain('adds a skip')
    expect(json.uncertainHits).toEqual([])
  })

  it('clears the hit on a no, and the policy result stands', async () => {
    const { code, json } = await run(NEW_TIMEOUT, { pull: PULL, [KEY]: answer('no') })
    expect(code).toBe(0)
    expect(json.nextStep).toEqual({ action: 'merge' })
    expect(json.clearedHits).toEqual([expect.objectContaining({ key: KEY, line: 12 })])
  })

  it('keeps the reason of the answer on a cleared hit', async () => {
    const reason = 'one minute is below the default'
    const { json } = await run(NEW_TIMEOUT, {
      pull: PULL,
      [KEY]: { ...answer('no'), reason },
    })
    expect(json.clearedHits[0].reason).toBe(reason)
  })

  it.each([
    ['yes', answer('yes'), 'answered "yes"'],
    ['unsure', answer('unsure'), 'answered "unsure"'],
    ['malformed', answer('perhaps'), 'no usable answer'],
    ['without outputs', { status: 'complete' }, 'no usable answer'],
    ['an error', { status: 'error', outputs: { raises: 'no' } }, 'no usable answer'],
  ])('escalates on an answer that is %s, naming the hit', async (_name, given, reason) => {
    const { code, json } = await run(NEW_TIMEOUT, { pull: PULL, [KEY]: given })
    expect(code).toBe(1)
    expect(json.nextStep.action).toBe('escalate')
    expect(json.nextStep.reason).toContain(reason)
    expect(json.nextStep.reason).toContain('vitest.config.ts:12')
    expect(json.clearedHits).toEqual([])
  })

  it('refuses an answer collected for another head', async () => {
    const { code, stderr } = await run(NEW_TIMEOUT, {
      pull: { ...PULL, head: OLD_HEAD },
      [KEY]: answer('no'),
    })
    expect(code).toBe(2)
    expect(stderr).toContain('run the classifiers again')
  })

  it('refuses a hit answer in a file that names no head', async () => {
    const { code, stderr } = await run(NEW_TIMEOUT, { [KEY]: answer('no') })
    expect(code).toBe(2)
    expect(stderr).toContain("need 'pull'")
  })

  it('ignores an answer for a different hit', async () => {
    const other = `${KEY.slice(0, -1)}${KEY.endsWith('0') ? '1' : '0'}`
    const { code, json } = await run(NEW_TIMEOUT, { pull: PULL, [other]: answer('no') })
    expect(code).toBe(1)
    expect(json.nextStep).toEqual({ action: 'collect_classifiers', missing: [KEY] })
    expect(json.clearedHits).toEqual([])
  })

  it('does not let an answer clear a hit when the diff also has an escalating hit', async () => {
    const both =
      NEW_TIMEOUT + diffOf({ path: 'test/a.test.ts', lines: ['+it.skip("x", () => {})'] })
    const { json } = await run(both, { pull: PULL, [KEY]: answer('no') })
    expect(json.nextStep.action).toBe('escalate')
  })
})
