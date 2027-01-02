import type { ClassifierOutput } from '../diffcheck/types.js'
import { isPlainObject } from './locals.js'
import type { ClassifierResult } from './types.js'

function allowed(output: ClassifierOutput, value: unknown): value is string | number {
  if (output.type === 'numeric') {
    return (
      Number.isInteger(value) && (value as number) >= output.min && (value as number) <= output.max
    )
  }
  return typeof value === 'string' && output.values.includes(value)
}

/** The longest `reason` an answer may carry. */
export const MAX_REASON = 300

/**
 * A reason is one short line of text. It explains the answer to a person and decides nothing, so
 * a bad one never costs the answer its outputs: a string is flattened to one line and cut to
 * MAX_REASON characters, and anything else, or a string with nothing in it, is dropped.
 */
function normalizeReason(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const line = value.replace(/\s+/g, ' ').trim().slice(0, MAX_REASON).trim()
  return line === '' ? undefined : line
}

/**
 * A classifier result from an answer's text, checked against the outputs the definition allows.
 * A string is the reason the answer is no result: it is not JSON, or an output is missing,
 * unknown, or outside its allowed values.
 *
 * One output is also the result's `value`, which a bare `repo/<name>` reads; every output is in
 * `outputs`, which `repo/<name>.<output>` reads.
 *
 * An answer may also carry a `reason`. It is kept on the result for a person to read and no
 * condition reads it. A string `reason` is flattened to one line (whitespace runs, newlines
 * included, become one space) and cut to MAX_REASON characters; an empty or non-string one is
 * dropped. A bad `reason` never makes the answer no result: the outputs are kept.
 */
export function checkAnswer(
  outputs: Record<string, ClassifierOutput>,
  text: string,
): ClassifierResult | string {
  let answer: unknown
  try {
    answer = JSON.parse(text)
  } catch {
    return 'the answer is not JSON'
  }
  if (!isPlainObject(answer)) return 'the answer is not a JSON object'
  const given = Object.keys(answer).find(
    (name) => name !== 'reason' && !Object.hasOwn(outputs, name),
  )
  if (given !== undefined) return `the answer names '${given}', which is not an output`
  const result: Record<string, string | number> = {}
  for (const [name, output] of Object.entries(outputs)) {
    const value = Object.hasOwn(answer, name) ? answer[name] : undefined
    if (!allowed(output, value)) return `output '${name}' is missing or not an allowed value`
    result[name] = value
  }
  const reason = normalizeReason(answer.reason)
  const values = Object.values(result)
  return {
    status: 'complete',
    ...(values.length === 1 ? { value: values[0]! } : {}),
    outputs: result,
    ...(reason === undefined ? {} : { reason }),
  }
}
