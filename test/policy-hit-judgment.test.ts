import { describe, expect, it } from 'vitest'
import { hitStep, judgeHits, type UncertainHit } from '../src/policy/hit-classifier.js'

const HIT: UncertainHit = {
  key: 'supervisor/test-retries#aaa',
  rule: 'may retry tests',
  file: 'a.ts',
}
const OTHER: UncertainHit = {
  key: 'supervisor/test-skips#bbb',
  rule: 'may skip tests',
  file: 'b.ts',
}
const none = { missing: [], refused: [], cleared: [] }

describe('judging the answers of uncertain hits', () => {
  it('has nothing to judge without hits', () => {
    expect(judgeHits([], {})).toEqual(none)
  })

  it('reads a result only under the key of a current hit', () => {
    const stale = {
      'supervisor/test-retries#zzz': { status: 'complete', outputs: { found: 'yes' } },
    } as const
    expect(judgeHits([HIT], stale)).toEqual({ ...none, missing: [HIT.key] })
  })

  it('does not read an inherited property as an answer', () => {
    const inherited = { ...HIT, key: 'toString' }
    expect(judgeHits([inherited], {}).missing).toEqual(['toString'])
  })

  it('clears on no, and gives the reason of a yes', () => {
    const more: UncertainHit = { ...OTHER, text: 'and 2 more changed files' }
    const results = {
      [HIT.key]: { status: 'complete', outputs: { found: 'no' }, reason: 'went down' },
      [OTHER.key]: { status: 'complete', outputs: { found: 'yes' }, reason: 'retry: 4' },
    } as const
    const judged = judgeHits([HIT, more], results)
    expect(judged.cleared).toEqual([{ ...HIT, reason: 'went down' }])
    expect(judged.refused).toEqual([
      'The classifier answered "yes" to "may skip tests" in b.ts and 2 more changed files: retry: 4',
    ])
  })

  it('refuses every answer that is not a plain no', () => {
    const refused = (result: object) =>
      judgeHits([HIT], { [HIT.key]: result as never }).refused.length
    expect(refused({ status: 'complete', outputs: { found: 'unsure' } })).toBe(1)
    expect(refused({ status: 'complete', outputs: {} })).toBe(1)
    expect(refused({ status: 'complete' })).toBe(1)
    expect(refused({ status: 'incomplete', outputs: { found: 'no' } })).toBe(1)
    expect(refused({ status: 'complete', outputs: { found: 'no' } })).toBe(0)
  })
})

describe('the step the hit answers force', () => {
  const merge = { action: 'merge' } as const

  it('leaves the step alone when every hit is cleared or there is none', () => {
    expect(hitStep(merge, none)).toBeUndefined()
    expect(hitStep(merge, { ...none, cleared: [HIT] })).toBeUndefined()
  })

  it('escalates on a refused hit, over any step', () => {
    const refused = { ...none, refused: ['one', 'two'], missing: ['k'] }
    expect(hitStep(merge, refused)).toEqual({ action: 'escalate', reason: 'one; two' })
    expect(hitStep({ action: 'escalate', reason: 'x' }, refused)).toEqual({
      action: 'escalate',
      reason: 'one; two',
    })
  })

  it('asks for a missing answer, joining the classifiers the step already waits on', () => {
    const missing = { ...none, missing: ['k1', 'k2'] }
    expect(hitStep(merge, missing)).toEqual({
      action: 'collect_classifiers',
      missing: ['k1', 'k2'],
    })
    const waiting = { action: 'collect_classifiers' as const, missing: ['repo/classify'] }
    expect(hitStep(waiting, missing)).toEqual({
      action: 'collect_classifiers',
      missing: ['repo/classify', 'k1', 'k2'],
    })
  })

  it('does not ask when the policy already escalates', () => {
    const step = { action: 'escalate', reason: 'uncovered' } as const
    expect(hitStep(step, { ...none, missing: ['k'] })).toBeUndefined()
  })
})
