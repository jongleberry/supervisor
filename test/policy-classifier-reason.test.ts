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

  it('refuses a reason that is not one short line', () => {
    const bad = ['', '  ', 'two\nlines', 'a\rb', 'x'.repeat(MAX_REASON + 1)]
    for (const reason of [...bad, 5, null]) {
      const text = JSON.stringify({ outcome: 'merge', reason })
      expect(checkAnswer(OUTPUTS, text), String(reason)).toContain("'reason' must be")
    }
    const longest = JSON.stringify({ outcome: 'merge', reason: 'x'.repeat(MAX_REASON) })
    expect(checkAnswer(OUTPUTS, longest)).toMatchObject({ status: 'complete' })
  })

  it('tells the agent it may give a reason', () => {
    const def = { description: 'Q', model: 'haiku', prompt: 'P', outputs: OUTPUTS }
    expect(buildClassifierInput('classify', def, 'diff')).toContain('`reason`')
  })
})
