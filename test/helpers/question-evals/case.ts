import { diffOf } from '../diff.js'

/** One eval case of a built-in question. Its files under `evals/` are written from this. */
export interface QuestionEval {
  /** The name of the question in `src/diffcheck/questions.ts`. */
  question: string
  expect: 'yes' | 'no'
  /** What the change does, and so why the answer is right. */
  says: string
  diff: string
}

type Files = Parameters<typeof diffOf>

/** The cases of one question, by name. The case directory is `<question>-<name>`. */
export function casesOf(
  question: string,
  cases: Record<string, [expect: 'yes' | 'no', says: string, ...files: Files]>,
): Record<string, QuestionEval> {
  return Object.fromEntries(
    Object.entries(cases).map(([name, [expect, says, ...files]]) => [
      `${question}-${name}`,
      { question, expect, says, diff: diffOf(...files) },
    ]),
  )
}

/** A new test that a change adds beside the one in question, as most real changes do. */
export const NEW_TEST: Files[number] = {
  path: 'test/rows.test.ts',
  start: 30,
  lines: [
    ' })',
    ' ',
    "+it('trims each cell', () => {",
    "+  expect(parseRow(' a , b ')).toEqual(['a', 'b'])",
    '+})',
    '+',
    " it('reads an empty row', () => {",
    "   expect(parseRow('')).toEqual([])",
  ],
}
