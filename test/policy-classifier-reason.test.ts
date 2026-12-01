import { describe, expect, it } from 'vitest'
import type { ClassifierOutput } from '../src/policy/classifier-def.js'
import { checkAnswer, MAX_REASON } from '../src/policy/classifier-answer.js'
import { buildClassifierInput } from '../src/policy/classifier-input.js'

const OUTPUTS: Record<string, ClassifierOutput> = {
  outcome: { type: 'criteria', values: ['merge', 'needs-human', 'needs-work'] },
}

describe('the single classifier answer', () => {
  it('reads the outcome as the value and keeps the reason on the result', () => {
    const text = '{"outcome":"merge","reason":"a SHA-pinned bump"}'
    expect(checkAnswer(OUTPUTS, text)).toEqual({
      status: 'complete',
      value: 'merge',
      outputs: { outcome: 'merge' },
      reason: 'a SHA-pinned bump',
    })
  })

  it('does not require a reason', () => {
    expect(checkAnswer(OUTPUTS, '{"outcome":"needs-human"}')).toEqual({
      status: 'complete',
      value: 'needs-human',
      outputs: { outcome: 'needs-human' },
    })
  })

  const answer = (reason: unknown) =>
    checkAnswer(OUTPUTS, JSON.stringify({ outcome: 'merge', reason }))
  const kept = { status: 'complete', value: 'merge', outputs: { outcome: 'merge' } }

  it('cuts a 400-character reason to the limit and keeps the outputs', () => {
    expect(answer('x'.repeat(400))).toEqual({ ...kept, reason: 'x'.repeat(MAX_REASON) })
  })

  it('flattens a two-line reason to one line', () => {
    expect(answer(' first\r\nsecond\n\n third ')).toEqual({
      ...kept,
      reason: 'first second third',
    })
  })

  it('drops a whitespace-only reason and keeps the outputs', () => {
    expect(answer(' \n\t ')).toEqual(kept)
  })

  it('drops a non-string reason and keeps the outputs', () => {
    for (const reason of [5, null, ['a'], { a: 1 }]) expect(answer(reason)).toEqual(kept)
  })

  it('keeps a valid reason unchanged, even at the limit', () => {
    expect(answer('a SHA-pinned bump')).toEqual({ ...kept, reason: 'a SHA-pinned bump' })
    const longest = 'x'.repeat(MAX_REASON)
    expect(answer(longest)).toEqual({ ...kept, reason: longest })
  })

  it('still refuses a missing output or a non-JSON reply', () => {
    expect(checkAnswer(OUTPUTS, '{"reason":"fine"}')).toContain("output 'outcome'")
    expect(checkAnswer(OUTPUTS, 'no')).toBe('the answer is not JSON')
  })

  it('tells the agent it may give a reason', () => {
    const def = { description: 'Q', model: 'haiku', prompt: 'P', outputs: OUTPUTS }
    expect(buildClassifierInput('classify', def, 'diff')).toContain('`reason`')
  })
})
