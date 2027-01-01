import { changeHits, type Entry } from './compare.js'
import { normalize } from './code-lines.js'
import { isProtectedPath } from '../policy/protected.js'
import { isCode } from './syntax.js'
import { settingText } from './script-text.js'
import { numberOf, textKey, textSettings } from './text-settings.js'
import { codeTimeouts, FLAG, KEYED, NAME, SETTER, stringTimeouts } from './timeout-code.js'
import {
  keyOn,
  numberIn,
  onTokens,
  setsOn,
  settingsNamed,
  stringsOn,
  type TokenSetting,
} from './token-settings.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** A timeout of 0 disables the timeout: it is the largest one. */
const limit = (value: number | null): number | null => (value === 0 ? Infinity : value)

const flagTimeouts = (text: string, line: DiffLine, whole: string): Entry[] =>
  textSettings(text, FLAG).map(({ name, expr }) => ({
    key: `${name} ${textKey(whole, FLAG)}`,
    name: name.toLowerCase(),
    value: limit(numberOf(expr)),
    line,
  }))

const asCut = (entry: Entry): Entry => ({ ...entry, cut: true })

/** Whether the first value is the timeout, as in `timeout=5` and `.timeout(5)`, not `with_timeout(fn, 60)`. */
const isFirst = ({ name, isCall }: TokenSetting): boolean => !isCall || SETTER.test(name)

/** What a setting read as tokens sets on the line. `key` is the line with its values blanked. */
function tokenTimeout(setting: TokenSetting, key: string, line: DiffLine): Entry[] {
  const { row, value, numbers } = setting
  const name = setting.name.toLowerCase()
  const entry = (limit: number | null) => ({ key: `${name} ${key}`, name, value: limit, line })
  if (isFirst(setting)) {
    // `client.timeout()` reads the timeout.
    return value[0] && setsOn(line, row, value[0]) ? [entry(limit(numberIn(value)))] : []
  }
  // Which argument is the timeout of `with_timeout(fn, 60)` is for the classifier to read.
  return numbers.some((number) => setsOn(line, row, number)) ? [entry(null)] : []
}

const timeoutsIn = settingsNamed(NAME)

const tokenTimeouts = (path: string, line: DiffLine): Entry[] | undefined =>
  onTokens(path, line, (reading) => {
    const settings = timeoutsIn(reading, line.at)
    const values = settings.flatMap((each) => (isFirst(each) ? each.value : each.numbers))
    const key = keyOn(reading, line, values)
    return [
      ...settings.flatMap((setting) => tokenTimeout(setting, key, line)),
      ...stringsOn(reading, line.at).flatMap((text) => [
        ...flagTimeouts(text, line, line.text),
        ...stringTimeouts(text, line, line.text),
      ]),
    ]
  })?.map(asCut)

/** The timeouts a line of configuration, of a command or of a language ast-grep does not read here may set. */
function textTimeouts(line: DiffLine, text: string): Entry[] {
  const key = textKey(text, KEYED)
  const keyed = textSettings(text, KEYED).flatMap(({ name, separator, expr, rest }): Entry[] => {
    const named = name.toLowerCase()
    const entry = { key: `${named} ${key}`, name: named, line }
    if (!separator.endsWith('(') || SETTER.test(name)) {
      return [{ ...entry, value: limit(numberOf(expr)) }]
    }
    // Which argument is the timeout of `with_timeout(fn, 60)` is for the classifier to read.
    // Its numbers are left out of the key, so the classifier is shown the call it replaces.
    const call = `${named} ${normalize(text.replace(/\d[\d_.]*/g, '#'))}`
    return /\d/.test(rest) ? [{ ...entry, key: call, value: null }] : []
  })
  // It may be a comment or data, so the classifier is asked about a match.
  return [...flagTimeouts(text, line, text), ...keyed].map(asCut)
}

/**
 * Every changed timeout is a hit unless a removed timeout of the same kind proves it stayed the same or
 * went down. A hit is `uncertain`, for the classifier, when the code around it is outside the hunk, when the
 * line is not read as JavaScript or TypeScript, or when the timeout is new and its value is readable or may be
 * test data. Every other hit escalates.
 */
export function timeoutHits(file: DiffFile, testFile: boolean): Hit[] {
  // A policy file is never asked about: a classifier cannot clear a change to what decides a merge.
  const ask = isProtectedPath(file.path) ? 'never' : 'new'
  const entriesOf = (line: DiffLine) =>
    isCode(file.path)
      ? codeTimeouts(file.path, line, testFile)
      : (tokenTimeouts(file.path, line) ?? textTimeouts(line, settingText(file.path, line)))
  return changeHits(file, 'raises a timeout', entriesOf, 'was: none', ask)
}
