import { normalize, unescaped } from './code-lines.js'
import { grammarOf, type Grammar } from './grammars.js'
import { readingsOf, withoutQuotes, type Reading, type Token } from './readings.js'
import { numberOf } from './text-settings.js'
import type { DiffLine } from './types.js'

/** A name in a list of tokens that is given a value: `timeout=5`, `"retries": 3`, `max_retries(3)`. */
export interface TokenSetting {
  name: string
  /** Whether the value is an argument: `max_retries(3)`, not `max_retries = 3`. */
  isCall: boolean
  row: number
  /** The first value: the tokens up to a comma, a closing bracket or the end of the line. Empty in `retry()`. */
  value: readonly Token[]
  /** The numbers in the arguments of a call, outside its blocks. */
  numbers: readonly Token[]
}

const ASSIGNS = /^(?:[-+*/%|&^]|\*\*|\/\/|<<|>>)?=$|^:=?$/
const OPENS = /^[([{]$/
const CLOSES = /^[)\]}]$/
const ENDS = /^[,;]$/
const NUMBER = /^["']?\d/

/** The most tokens read of a value, and of a call's arguments: many unclosed calls would each read to the end. */
const MAX_VALUE = 50
const MAX_ARGUMENTS = 1000

/** `read` computed once for each reading: a rule asks about every line of a hunk. */
export function perReading<T>(read: (reading: Reading) => T): (reading: Reading) => T {
  const known = new WeakMap<Reading, { value: T }>()
  return (reading) => {
    const found = known.get(reading) ?? { value: read(reading) }
    known.set(reading, found)
    return found.value
  }
}

/** The numbers in a call's arguments, from `start` to its closing bracket and outside `{}` blocks. */
function numbersFrom(tokens: readonly Token[], start: number): Token[] {
  const numbers: Token[] = []
  let [depth, blocks] = [0, 0]
  for (const token of tokens.slice(start, start + MAX_ARGUMENTS)) {
    if (CLOSES.test(token.text)) depth -= 1
    if (depth < 0) break
    if (OPENS.test(token.text)) depth += 1
    if (token.text === '{') blocks += 1
    if (token.text === '}') blocks -= 1
    if (blocks === 0 && NUMBER.test(token.text)) numbers.push(token)
  }
  return numbers
}

/** The tokens of the value that starts at `start`. In `timeout: int = 5` it comes after a type. */
function valueFrom(
  tokens: readonly Token[],
  start: number,
  { typed, inBrackets }: { typed: boolean; inBrackets: boolean },
): Token[] {
  let value: Token[] = []
  let depth = 0
  for (const token of tokens.slice(start, start + MAX_VALUE)) {
    if (depth === 0 && (ENDS.test(token.text) || CLOSES.test(token.text))) break
    const last = value.at(-1)
    // In `f(timeout=5` the next line can go on with `* 60)`. Outside brackets `*p = 1` is a new statement.
    const goesOn = inBrackets && token.text === '*'
    if (depth === 0 && last && last.row !== token.row && !goesOn) break
    if (OPENS.test(token.text)) depth += 1
    if (CLOSES.test(token.text)) depth -= 1
    value.push(token)
    if (typed && depth === 0 && token.text === '=') value = []
  }
  return value
}

/** Whether the name at `i` is a key or a field, as in `{"retries":`, and not the end of `if timeout:`. */
function isKey(tokens: readonly Token[], i: number): boolean {
  const before = tokens[i - 1]
  return !before || before.row !== tokens[i]!.row || /^[{,]$/.test(before.text)
}

/** How many brackets are open at each token. One that only closes here was opened above the hunk. */
function depthsOf(tokens: readonly Token[]): number[] {
  let depth = 0
  const depths = tokens.map(({ text }) => {
    if (OPENS.test(text)) depth += 1
    if (CLOSES.test(text)) depth -= 1
    return depth
  })
  const above = depths.reduce((least, each) => Math.min(least, each), 0)
  return depths.map((each) => each - above)
}

function settingAt(
  tokens: readonly Token[],
  i: number,
  name: string,
  inBrackets: boolean,
): TokenSetting[] {
  const separator = tokens[i + 1]!
  const isCall = !tokens[i]!.isString && separator.text === '('
  if (!isCall && !ASSIGNS.test(separator.text)) return []
  const typed = separator.text === ':'
  // `if timeout:` is not given the statement below it.
  if (typed && tokens[i + 2]?.row !== separator.row && !isKey(tokens, i)) return []
  const value = valueFrom(tokens, i + 2, { typed, inBrackets })
  if (!value[0] && !isCall) return []
  const numbers = isCall ? numbersFrom(tokens, i + 2) : []
  return [{ name, isCall, row: tokens[i]!.row, value, numbers }]
}

/** Reads the settings whose name `pattern` matches and that have their name or a value on a line. */
export function settingsNamed(pattern: RegExp): (reading: Reading, at: number) => TokenSetting[] {
  const byRow = perReading(({ tokens }) => {
    const rows = new Map<number, TokenSetting[]>()
    const depths = depthsOf(tokens)
    for (const [i, { text, isString }] of tokens.slice(0, -1).entries()) {
      const name = isString ? withoutQuotes(text) : text
      if (!pattern.test(name)) continue
      for (const setting of settingAt(tokens, i, name, depths[i]! > 0)) {
        const { row, value, numbers } = setting
        for (const at of new Set([
          row,
          ...[...value.slice(0, 1), ...numbers].map((token) => token.row),
        ])) {
          rows.set(at, [...(rows.get(at) ?? []), setting])
        }
      }
    }
    return rows
  })
  return (reading, at) => byRow(reading).get(at) ?? []
}

/** The number a value is, or `null` when it is not plain. */
export const numberIn = (value: readonly Token[]): number | null =>
  numberOf(value.map(({ text }) => text).join(' '))

/**
 * Whether the line sets a value: it starts there, or the name is there and the value's line did not change.
 * A call with no arguments is on the line of its name.
 */
export const setsOn = (
  line: DiffLine,
  row: number,
  value: Token = { text: '', row, isString: false },
): boolean => value.row === line.at || (row === line.at && !line.changed.has(value.row))

const tokensByRow = perReading(({ tokens }) => Map.groupBy(tokens, ({ row }) => row))

/**
 * The tokens of a line as a pairing key, with the values of its settings blanked. A comma at its end is left
 * out: a line gains one when another is added below it.
 */
export function keyOn(reading: Reading, line: DiffLine, value: readonly Token[]): string {
  const blank = new Set(value)
  const onLine = tokensByRow(reading).get(line.at) ?? []
  const end = onLine.at(-1)?.text === ',' ? -1 : undefined
  const texts = onLine.slice(0, end).map((token) => (blank.has(token) ? '#' : token.text))
  return normalize(texts.filter((text, i) => text !== '#' || texts[i - 1] !== '#').join(' '))
}

const stringsByRow = perReading(({ tokens }) => {
  const lines = tokens
    .filter(({ isString }) => isString)
    .flatMap(({ text, row }) =>
      withoutQuotes(text)
        .split('\n')
        .map((line, i) => ({ text: unescaped(line), row: row + i })),
    )
  return Map.groupBy(lines, ({ row }) => row)
})

/** The text of the strings on a line, without their quotes. */
export const stringsOn = (reading: Reading, at: number): string[] =>
  (stringsByRow(reading).get(at) ?? []).map(({ text }) => text)

/**
 * What `read` finds on a line of a file read as tokens, in the first reading that finds something.
 * `undefined` when only the text of the line can be matched: no grammar reads the file, or the parser made
 * no token of something on the line.
 */
export function onTokens<T>(
  path: string,
  line: DiffLine,
  read: (reading: Reading, language: Grammar) => T[],
): T[] | undefined {
  const language = grammarOf(path)
  if (!language) return undefined
  const readings = readingsOf(language, line.side)
  if (!readings || readings[0].unread.has(line.at)) return undefined
  for (const reading of readings) {
    const found = read(reading, language)
    if (found.length > 0) return found
  }
  return []
}
