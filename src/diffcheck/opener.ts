import type { DiffLine } from './types.js'

/** The call a test runner owns: `it`, `test`, `describe`, the hooks, and their `.each`/`.skip` forms. */
const TEST_CALL =
  /(?<![\w$.])(?:it|test|describe|suite|beforeEach|afterEach|beforeAll|afterAll)\b(?:\.\w+)*(?:\(.*\)|\[.*\])?\s*$/

/** What can come before a `/` that starts a regex literal instead of dividing. */
const OPERATOR = /[(,=:[!&|?{};+\-*%<>~^]/
const KEYWORD = /\b(?:return|typeof|case|void|in|of|delete|throw|else|do|await|yield)$/

/** Whether the `/` at `col` could start a regex literal: nothing, an operator or a keyword before it. */
function startsRegex(text: string, col: number): boolean {
  let end = col
  while (end > 0 && /\s/.test(text[end - 1]!)) end -= 1
  return (
    end === 0 ||
    OPERATOR.test(text[end - 1]!) ||
    KEYWORD.test(text.slice(Math.max(0, end - 10), end))
  )
}

/**
 * The text before the `(` that a closing `}, 2000)` line pairs with, found by scanning the hunk's lines
 * before it. Parentheses in strings and comments do not count. `undefined` when no opener is in the
 * hunk, or the hunk ends inside a block comment or template literal, or a `/` could start a regex literal (whose
 * quotes and brackets this scan does not read), so it cannot be read reliably.
 */
function openerHead(line: DiffLine): string | undefined {
  const heads: string[] = []
  let quote: string | undefined
  let comment = false
  for (let at = 0; at < line.at; at += 1) {
    const text = line.side[at]!
    for (let col = 0; col < text.length; col += 1) {
      const char = text[col]!
      if (comment) {
        if (char === '*' && text[col + 1] === '/') {
          comment = false
          col += 1
        }
      } else if (quote) {
        if (char === '\\') col += 1
        else if (char === quote) quote = undefined
      } else if (char === '/' && text[col + 1] === '/') break
      else if (char === '/' && text[col + 1] === '*') {
        comment = true
        col += 1
      } else if (char === '/' && startsRegex(text, col)) return undefined
      else if (char === "'" || char === '"' || char === '`') quote = char
      else if (char === '(') heads.push(text.slice(0, col))
      else if (char === ')') heads.pop()
    }
    // Only a template literal runs over a line break.
    if (quote !== '`') quote = undefined
  }
  return comment || quote ? undefined : heads.at(-1)
}

/**
 * Whether a closing line such as `}, 2000)` ends a test call. A call whose opener is not in the hunk,
 * or cannot be read, counts as one, so a raised timeout is never missed for lack of context.
 */
export function closesTestCall(line: DiffLine): boolean {
  const head = openerHead(line)
  return head === undefined || TEST_CALL.test(head)
}
