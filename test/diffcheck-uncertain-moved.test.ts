import { describe, expect, it } from 'vitest'
import { scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'

const PATH = 'playwright.config.ts'
const answers = (diff: string) =>
  scanDiff(diff, ['tradeoff']).map((hit) => `${hit.rule}:${hit.answer}`)
const oneHunk = (lines: string[]) => diffOf({ path: PATH, lines, start: 4 })
const twoHunks = (first: string[], second: string[]) =>
  `${diffOf({ path: PATH, lines: first, start: 4 }).trimEnd()}\n@@ -40,0 +40,${second.length} @@ ctx\n${second.join('\n')}\n`

describe('a raise is never new when the setting was removed elsewhere in the file', () => {
  it('escalates a raise moved past an unchanged line', () => {
    const lines = ['-  timeout: 5000,', '   retries: 0,', '+  timeout: 20000,']
    expect(answers(oneHunk(lines))).toEqual(['raises a timeout:escalate'])
  })

  it('escalates a raise whose removal is in another hunk', () => {
    const diff = twoHunks(['-  timeout: 5000,'], ['+  timeout: 20000,'])
    expect(answers(diff)).toEqual(['raises a timeout:escalate'])
  })

  it('stays uncertain for a new setting with no removal in the file', () => {
    expect(answers(oneHunk(['   retries: 0,', '+  timeout: 20000,']))).toEqual([
      'raises a timeout:uncertain',
    ])
  })

  it('stays uncertain when only a different setting was removed', () => {
    const lines = ['-  expect: { timeout: 5000 },', '   retries: 0,', '+  timeout: 20000,']
    expect(answers(oneHunk(lines))).toEqual(['raises a timeout:uncertain'])
  })
})
