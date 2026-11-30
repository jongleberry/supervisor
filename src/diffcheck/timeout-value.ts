const NUM = String.raw`\d[\d_]*(?:\.\d+)?`
const PRODUCT = String.raw`${NUM}(?:\s*\*\s*${NUM})*`
/** Any simple expression: `2000`, `10 * 1000`, `LONG_TIMEOUT`, `cfg.ms * 2`. */
const EXPR = String.raw`[\w$.]+(?:\s*[-+*/]\s*[\w$.]+)*`
const TAIL = String.raw`\s*\)\s*;?\s*$`
const LAST = String.raw`[^,(){}]+?`
const TITLED = String.raw`(?:it|test|describe|suite)\b(?:\.\w+)*(?:\([^()]*\))?\(.*,.*,\s*(${LAST})`
const HOOK = String.raw`(?:beforeEach|afterEach|beforeAll|afterAll)\b(?:\.\w+)*\(.*,\s*(${LAST})`
const LITERAL = new RegExp(`^${PRODUCT}$`)

/** A closing `}, 2000)` line. */
const CLOSING = new RegExp(String.raw`^\s*\}\s*,\s*(${EXPR})${TAIL}`, 'd')
/**
 * A one-line test call with an argument after the callback: `it('x', fn, 2000)`, `it('x', run, LIMIT)`,
 * `beforeAll(fn, ms * 2)`. Whatever it is, it is read as the timeout: an unreadable one is a hit.
 */
const CALL_TRAILING = new RegExp(String.raw`^\s*(?:${TITLED}|${HOOK})\s*${TAIL}`, 'd')
/** An options object that is not the last argument: `it('x', { timeout: 5 }, fn)`. */
const OPTIONS_BEFORE = /\}\s*,[^,]*$/
const INLINE_CALLBACK = /=>|\bfunction\b/
/**
 * A timeout key, setter or flag and what follows it: `timeout: x`, `testTimeout = x`, `setTimeout(x)`,
 * `--timeout 5`. A `...Error` or `...Exception` name is a class, not a setting.
 */
const KEYED =
  /([\w-]*timeout(?!\w*(?:error|exception))[\w-]*)['"]?(?:\s*[:=(]|(?<=--\S*)\s+(?=\S)|\s+(?=\d))\s*([^,;})\]]*)/gi
/** A timeout name with no value: `{ timeout }` or a bare `testTimeout,`. */
const SHORTHAND = /(?:^|[{,])\s*([\w-]*timeout(?!\w*(?:error|exception))[\w-]*)\s*(?:[,}]|$)/gi

/** The number in `expr`, or `null` when it is not a plain number or product of numbers. */
export function numberOf(expr: string): number | null {
  const text = expr
    .replace(/\s(?:#|\/\/).*$/, '')
    .trim()
    .replace(/^(['"`])(.*)\1$/, '$2')
    .replace(/^(\d.*?)['"`]+$/, '$1')
  if (!LITERAL.test(text)) return null
  return text.split('*').reduce((product, part) => product * Number(part.replaceAll('_', '')), 1)
}

/** A timeout of 0 disables the timeout: it is the largest one. */
function timeoutOf(expr: string): number | null {
  const value = numberOf(expr)
  return value === 0 ? Infinity : value
}

/** The timeout passed as the last argument of a test call, and whether it sits on a closing `}` line. */
export function positional(
  text: string,
): { key: string; value: number | null; closing: boolean } | undefined {
  for (const pattern of [CLOSING, CALL_TRAILING]) {
    const found = pattern.exec(text)
    const group = [1, 2].find((at) => found?.[at] !== undefined)
    if (found === null || group === undefined) continue
    const expr = found[group]!
    if (pattern === CALL_TRAILING && OPTIONS_BEFORE.test(text) && !INLINE_CALLBACK.test(text))
      continue
    const key = blank(text, found.indices![group]![1], expr)
    return { key, value: timeoutOf(expr), closing: pattern === CLOSING }
  }
  return undefined
}

/**
 * What a setting belongs to: its line with the value blanked, so a lowered timeout in one script or
 * block never proves a raised one in another. `end` is where the value ends; the value runs to it.
 */
export function blank(text: string, end: number, value: string): string {
  return `${text.slice(0, end - value.length)}#${text.slice(end)}`
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,;]$/, '')
}

/** Every timeout setting on a line, by name, with its number or `null` when it is not a plain number. */
export function namedTimeouts(text: string): { key: string; value: number | null }[] {
  const keyed = [...text.matchAll(KEYED)].map((match) => {
    const [whole, name, expr] = match
    return {
      key: blank(text, match.index + whole.length, expr!),
      // A flag takes the next word only: `--timeout 5000 --coverage`.
      value: timeoutOf(name!.startsWith('--') ? expr!.split(/\s/)[0]! : expr!),
    }
  })
  const bare = [...text.matchAll(SHORTHAND)].map(([, name]) => ({
    key: `${name!.toLowerCase()}#shorthand`,
    value: null,
  }))
  return [...keyed, ...bare]
}
