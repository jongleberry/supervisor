import type { DiffLine } from './types.js'

/** The call a test runner owns: `it`, `test`, `describe`, the hooks, and their `.each`/`.skip` forms. */
const TEST_CALL =
  /(?<![\w$.])(?:it|test|describe|suite|beforeEach|afterEach|beforeAll|afterAll)\b(?:\.\w+)*(?:\(.*\)|\[.*\])?\s*$/

/** The text before the `(` that a closing `}, 2000)` line pairs with, found by walking back the hunk. */
function openerHead(line: DiffLine): string | undefined {
  let depth = 1
  for (let at = line.at - 1; at >= 0; at -= 1) {
    const text = line.side[at]!
    for (let col = text.length - 1; col >= 0; col -= 1) {
      if (text[col] === ')') depth += 1
      else if (text[col] === '(' && (depth -= 1) === 0) return text.slice(0, col)
    }
  }
  return undefined
}

/**
 * Whether a closing line such as `}, 2000)` ends a test call. A call whose opener is not in the hunk
 * counts as one, so a raised timeout is never missed for lack of context.
 */
export function closesTestCall(line: DiffLine): boolean {
  const head = openerHead(line)
  return head === undefined || TEST_CALL.test(head)
}
