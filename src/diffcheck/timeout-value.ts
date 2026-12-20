import { stripComment } from './strip-comment.js'

const NUM = String.raw`\d[\d_]*(?:\.\d+)?`
const PRODUCT = String.raw`${NUM}(?:\s*\*\s*${NUM})*`
/** Any simple expression: `2000`, `10 * 1000`, `LONG_TIMEOUT`, `cfg.ms * 2`. */
const EXPR = String.raw`[\w$.]+(?:\s*[-+*/]\s*[\w$.]+)*`
const TAIL = String.raw`\s*,?\s*\)\s*;?\s*$`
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
/** A timeout key or setter and what follows it: `timeout: x`, `testTimeout = x`, `setTimeout(x)`. */
const KEYED =
  /([\w-]*timeout(?!\w*(?:error|exception))[\w-]*)['"]?(\s*[:=(]|\s+(?=\d))\s*([^,;})\]]*)/gi
/**
 * The names a call sets a timeout through: `setTimeout`, `setDefaultNavigationTimeout`, mocha's
 * `this.timeout(5000)`. Another call that merely has "timeout" in its name, such as a guard
 * `protectPlaywrightHookTimeouts(...)` or `withTimeout(fn, ms)`, is not a setting.
 */
const SETTER = /^(?:set[\w-]*timeout|timeout)$/i
/**
 * A timeout flag and its value, which ends at the next space: `--timeout 5000 --hookTimeout=1000`. A
 * `...Error` or `...Exception` name is a class, not a setting.
 */
const FLAG =
  /(--[\w-]*timeout(?!\w*(?:error|exception))[\w-]*)(\s*[:=(]\s*|\s+(?=\S))([^\s,;})\]]*)/gi
/** A bare numeric argument line of a call that spans lines: `30000,`. */
const BARE = new RegExp(String.raw`^\s*(${PRODUCT})\s*,\s*$`)
/** A timeout name with no value: `{ timeout }` or a bare `testTimeout,`. */
const SHORTHAND = /(?:^|[{,])\s*([\w-]*timeout(?!\w*(?:error|exception))[\w-]*)\s*(?:[,}]|$)/gi

/**
 * The timeout on a line of its own, such as the last argument of Prettier's multi-line `it(` / `'title',`
 * / `fn,` / `30000,` / `)`. Only a number is read: `LIMIT,` cannot be told from the callback `fn,`, and the
 * caller decides whether the line sits in a test call. This is a line-by-line read, not a parser.
 */
export function bareTimeout(text: string): number | undefined {
  const found = BARE.exec(text)
  return found ? timeoutOf(found[1]!)! : undefined
}

/** The number in `expr`, or `null` when it is not a plain number or product of numbers. */
export function numberOf(expr: string): number | null {
  const text = stripComment(expr)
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
  return normalize(`${text.slice(0, end - value.length)}#${text.slice(end)}`)
}

/** A line with its spacing, trailing comma before `)` and trailing `,` or `;` removed. */
function normalize(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/,\s*\)/g, ')')
    .replace(/[,;]$/, '')
}

const WHOLE_STRING = /^\s*(['"`])[^'"`]*\1\s*$/

/** The pieces of a call's arguments between `,`, `(` and `)` outside strings; a string stays whole in its piece. */
function splitArguments(text: string): string[] {
  const parts = ['']
  let quote = ''
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!
    if (quote) {
      const escaped = char === '\\' ? text.slice(at, at + 2) : char
      if (char === quote) quote = ''
      parts[parts.length - 1] += escaped
      at += escaped.length - 1
    } else if (char === ',' || char === '(' || char === ')') parts.push('')
    else {
      if (char === "'" || char === '"' || char === '`') quote = char
      parts[parts.length - 1] += char
    }
  }
  return parts
}

/**
 * A call that is not a setter but has "timeout" in its name, such as `withTimeout(fn, 60_000)`, sets one
 * only when an argument on the line is a number or a product of numbers; `guard(test.info())` sets none.
 */
function numericArgument(text: string, match: RegExpMatchArray) {
  const start = match.index! + match[0].indexOf('(', match[1]!.length) + 1
  let at = start
  let found: { key: string; value: number | null }[] = []
  // The call's own arguments end at its matching `)`: `withTimeout(fn, 60_000).then(() => run(1))` is 60_000.
  // A parenthesis inside a string does not count: `withTimeout(() => run(")"), 60_000)`.
  let depth = 1
  let end = start
  let quote = ''
  let regex = false
  for (; end < text.length && depth > 0; end++) {
    const char = text[end]!
    if (quote) {
      if (char === '\\') end++
      else if (char === quote) quote = ''
    } else if (char === "'" || char === '"' || char === '`') quote = char
    else {
      // Any `/` could open a regex literal (also after `return` or `typeof`) and hide a parenthesis.
      if (char === '/') regex = true
      depth += char === '(' ? 1 : char === ')' ? -1 : 0
    }
  }
  // Fail safe: an unreadable timeout (null) escalates, where a missed one would not.
  if (regex && /\d/.test(text.slice(start))) {
    return [{ key: blank(text, text.length, text.slice(start)), value: null }]
  }
  // The last number wins: `withTimeout(() => run(1), 60_000)` is 60_000, not the 1.
  for (const argument of splitArguments(text.slice(start, depth === 0 ? end - 1 : end))) {
    at += argument.length + 1
    // Text inside a string is not a number: `'retry 1'`. A lone quoted number still reads as one.
    if (/['"`]/.test(argument) && !WHOLE_STRING.test(argument)) continue
    if (numberOf(argument) !== null)
      found = [{ key: blank(text, at - 1, argument), value: timeoutOf(argument) }]
  }
  return found
}

/** Every timeout setting on a line, by name, with its number or `null` when it is not a plain number. */
export function namedTimeouts(text: string): { key: string; value: number | null; at?: number }[] {
  // Each flag is its own entry, keyed by its name and the line with every flag's value blanked.
  const flagLine = normalize(text.replace(FLAG, (_, name: string, sep: string) => `${name}${sep}#`))
  const flags = [...text.matchAll(FLAG)].map(([, name, , expr]) => ({
    key: `${name!.toLowerCase()} ${flagLine}`,
    value: timeoutOf(expr!),
  }))
  const rest = text.replace(FLAG, (flag) => ' '.repeat(flag.length))
  const keyed = [...rest.matchAll(KEYED)].flatMap((match) => {
    const [whole, name, sep, expr] = match
    if (sep!.endsWith('(') && !SETTER.test(name!)) return numericArgument(text, match)
    const key = blank(text, match.index + whole.length, expr!)
    return [{ key, value: timeoutOf(expr!), ...(sep!.trim() === ':' && { at: match.index }) }]
  })
  const bare = [...text.matchAll(SHORTHAND)].map(([, name]) => ({
    key: `${name!.toLowerCase()}#shorthand`,
    value: null,
  }))
  return [...flags, ...keyed, ...bare]
}
