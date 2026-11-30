const NUM = String.raw`\d[\d_]*(?:\.\d+)?`
/** A number or a product of numbers, such as `5000` or `10 * 1_000`. */
const LITERAL = new RegExp(String.raw`^${NUM}(?:\s*\*\s*${NUM})*$`)
/** A timeout key or setter, then what follows it: `timeout: x`, `testTimeout = x`, `setTimeout(x)`, `--timeout 5`. */
const KEYED = /timeout[\w-]*['"]?(?:\s*[:=(]|\s+(?=\d))\s*([^,;})\]]*)/gi
/** The last argument of a test call: `}, 2000)` or `it('x', fn, 10 * 1000)`. */
const POSITIONAL = new RegExp(String.raw`,\s*(${NUM}(?:\s*\*\s*${NUM})*)\s*\)\s*;?\s*(?:\/\/.*)?$`)

/** The number, `null` when the timeout is set to something unreadable, `undefined` when none is set. */
export type TimeoutValue = number | null | undefined

function evaluate(expr: string): number | null {
  const text = expr
    .replace(/\s(?:#|\/\/).*$/, '')
    .trim()
    .replace(/^(['"`])(.*)\1$/, '$2')
    .replace(/^(\d.*?)['"`]+$/, '$1')
  if (!LITERAL.test(text)) return null
  const value = text
    .split('*')
    .reduce((product, part) => product * Number(part.replaceAll('_', '')), 1)
  // A timeout of 0 disables the timeout: it is the largest one.
  return value === 0 ? Infinity : value
}

/** The timeout a line sets: its `timeout` property or setter value, else its positional argument. */
export function timeoutValue(text: string): TimeoutValue {
  const positional = POSITIONAL.exec(text)?.[1]
  if (positional !== undefined) return evaluate(positional)
  for (const [, expr] of text.matchAll(KEYED)) return evaluate(expr!)
  return undefined
}

/** Whether a timeout line changed from `before` to `after` to a longer or unreadable timeout. */
export function timeoutRaised(before: string, after: string): boolean {
  const [was, now] = [timeoutValue(before), timeoutValue(after)]
  if (now === undefined) return false
  return now === null || was === undefined || was === null || now > was
}
