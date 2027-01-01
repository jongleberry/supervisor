import type { Grammar } from './grammars.js'
import type { Reading, Token } from './readings.js'
import {
  numberIn,
  onTokens,
  perReading,
  setsOn,
  settingsNamed,
  stringsOn,
  type TokenSetting,
} from './token-settings.js'
import type { DiffLine } from './types.js'

type Words = readonly (string | RegExp)[]

const isWord = (token: Token | undefined, word: string | RegExp): boolean =>
  token !== undefined && (typeof word === 'string' ? token.text === word : word.test(token.text))

/** The lines that any of `phrases` starts on. */
const rowsOf = (phrases: readonly Words[]) =>
  perReading(
    ({ tokens }) =>
      new Set(
        tokens
          .filter((_, i) =>
            phrases.some((words) => words.every((word, n) => isWord(tokens[i + n], word))),
          )
          .map(({ row }) => row),
      ),
  )

/** What skips a test, as the tokens it is written with. */
const SKIPS = {
  go: rowsOf([['t', '.', /^Skip(?:f|Now)?$/, '(']]),
  java: rowsOf([['@', /^(?:Ignore|Disabled)$/]]),
  python: rowsOf([
    ['pytest', '.', 'mark', '.', /^(?:skip|skipif|xfail)$/],
    ['pytest', '.', /^(?:skip|xfail)$/, '('],
  ]),
  rust: rowsOf([['#', '[', 'ignore']]),
}

/** A setting that some values turn on: how it is found, and whether a value does. */
type Switch = readonly [
  read: (reading: Reading, at: number) => TokenSetting[],
  isOn: (value: readonly Token[]) => boolean,
]

/** What a rule looks for in a file read as tokens. */
export interface TokenRule {
  /** The lines that do it whatever follows, such as `@Ignore`. */
  rows?: Partial<Record<Grammar, (reading: Reading) => ReadonlySet<number>>>
  switches: readonly Switch[]
  /** What a command in a string sets. */
  flags?: RegExp
}

const is = (pattern: RegExp) => (value: readonly Token[]) => pattern.test(value[0]!.text)

export const SKIP: TokenRule = {
  rows: SKIPS,
  switches: [[settingsNamed(/^skip$/), is(/^(?:true$|["'`])/)]],
}

export const WORKERS = /^(?:maxWorkers|workers|maxConcurrency|max_workers|numWorkers)$/
export const PARALLEL = /^(?:fileParallelism|fullyParallel)$/

export const SERIAL: readonly Switch[] = [
  [settingsNamed(WORKERS), (value) => numberIn(value) === 1],
  [settingsNamed(PARALLEL), is(/^false$/i)],
  [settingsNamed(/^singleThread$/), is(/^true$/i)],
  [settingsNamed(/^mode$/), is(/^["']serial["']$/)],
]

/** Whether the line does what the rule looks for, or `undefined` when only its text can be matched. */
export function runsOn(rule: TokenRule, path: string, line: DiffLine): boolean | undefined {
  const { rows, switches, flags } = rule
  return onTokens(path, line, (reading, language) => {
    const found =
      rows?.[language]?.(reading).has(line.at) ||
      switches.some(([read, isOn]) =>
        read(reading, line.at).some(
          ({ row, value, isCall }) => !isCall && setsOn(line, row, value[0]!) && isOn(value),
        ),
      ) ||
      (flags !== undefined && stringsOn(reading, line.at).some((text) => flags.test(text)))
    return found ? [true] : []
  })?.includes(true)
}
