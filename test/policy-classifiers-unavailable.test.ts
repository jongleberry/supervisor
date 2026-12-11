import { describe, expect, it } from 'vitest'
import { hitKey, scanDiff } from '../src/diffcheck/index.js'
import type { PullCheckResult } from '../src/policy/pull-check.js'
import { escalateUnavailable } from '../src/policy/unavailable.js'
import { diffOf } from './helpers/diff.js'
import { check, fixture, policyDir } from './helpers/pull.js'

const NEW_TIMEOUT = diffOf({
  path: 'vitest.config.ts',
  lines: ['+  testTimeout: 5000,'],
  start: 12,
})
const KEY = hitKey(scanDiff(NEW_TIMEOUT)[0]!)
const OPTIONS = ['--dir', policyDir('pull-facts'), '--json']

const resultOf = (nextStep: PullCheckResult['nextStep']) =>
  ({ nextStep, policyNextStep: { action: 'merge' } }) as PullCheckResult

describe('escalateUnavailable', () => {
  const waiting = resultOf({ action: 'collect_classifiers', missing: ['repo/classify', 'k'] })

  it('escalates a wait on an unavailable classifier and names only the stuck ones', () => {
    const out = escalateUnavailable(waiting, ['k', 'other'])
    expect(out.nextStep).toEqual({
      action: 'escalate',
      reason: expect.stringContaining('answer k, so it will never have a result'),
    })
    expect(out.policyNextStep).toEqual({ action: 'merge' })
  })

  it('leaves a wait on classifiers that can still be answered', () => {
    expect(escalateUnavailable(waiting, [])).toBe(waiting)
    expect(escalateUnavailable(waiting, ['unrelated'])).toBe(waiting)
  })

  it('leaves every other step alone', () => {
    const merge = resultOf({ action: 'merge' })
    expect(escalateUnavailable(merge, ['k'])).toBe(merge)
  })
})

describe('policy check --classifiers-unavailable', () => {
  const run = async (extra: string[]) => {
    const result = await check(fixture({ diff: NEW_TIMEOUT }), [...OPTIONS, ...extra])
    return { ...result, json: result.stdout.startsWith('{') ? JSON.parse(result.stdout) : {} }
  }

  it('still asks for the classifier when an agent exists (no flag)', async () => {
    const { code, json } = await run([])
    expect(code).toBe(1)
    expect(json.nextStep).toEqual({ action: 'collect_classifiers', missing: [KEY] })
  })

  it('escalates when the missing classifier is named, by comma or repeated flag', async () => {
    for (const extra of [
      ['--classifiers-unavailable', KEY],
      ['--classifiers-unavailable', `repo/classify,${KEY}`],
      ['--classifiers-unavailable', `repo/classify, ${KEY} ,`],
      ['--classifiers-unavailable', 'repo/classify', '--classifiers-unavailable', KEY],
    ]) {
      const { code, json } = await run(extra)
      expect(code).toBe(1)
      expect(json.nextStep.action).toBe('escalate')
      expect(json.nextStep.reason).toContain(KEY)
    }
  })

  it('keeps asking when only an unrelated classifier is named', async () => {
    const { json } = await run(['--classifiers-unavailable', 'repo/classify'])
    expect(json.nextStep).toEqual({ action: 'collect_classifiers', missing: [KEY] })
  })

  it('refuses the flag without a value or without a pull request', async () => {
    const noValue = await run(['--classifiers-unavailable'])
    expect(noValue.code).toBe(2)
    expect(noValue.stderr).toContain('--classifiers-unavailable')
    const input = await check(fixture({}), ['--input', 'x.json', '--classifiers-unavailable', 'a'])
    expect(input.code).toBe(2)
    expect(input.stderr).toContain('--classifiers-unavailable')
  })
})
