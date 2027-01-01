import { keyOn, lineKey, setsOn, stringsIn } from './code-lines.js'
import {
  argumentsOf,
  calleeOf,
  calleeRow,
  callsIn,
  isUnreadLine,
  numberIn,
  settingsIn,
} from './code-settings.js'
import { changeHits, type Entry } from './compare.js'
import { isProtectedPath } from '../policy/protected.js'
import { isCode, perTree, treeOf } from './syntax.js'
import { settingText } from './script-text.js'
import { numberOf, textKey, textSettings } from './text-settings.js'
import {
  keyOn as tokenKey,
  numberIn as tokenNumber,
  onTokens,
  setsOn as tokenSetsOn,
  settingsNamed,
  stringsOn,
} from './token-settings.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

const NAMES =
  'retries|retry|retryTimes|maxRetries|max_retries|max[-_]attempts|reruns?|rerunFailures?'
const NAME = new RegExp(`^(?:${NAMES})$`, 'i')
const CALL = new RegExp(`(?:^|\\.)(?:${NAMES})$`, 'i')
const KEYED = new RegExp(`((?<![\\w-])(?:${NAMES})\\b)(['"]?\\s*[:=(]\\s*)([^,;})\\]]*)`, 'gi')
const FLAG = /(--(?:retries|reruns?|retry)\b)([= ]?\s*)([^\s"',;]*)/gi
/** A variable set for a command: `RETRIES=5 npx playwright test`. */
const VARIABLE = new RegExp(`(?<=^|[\\s'"\`])(${NAMES})(=)(["']?\\d+["']?)`, 'gi')
/** A parameter of a URL: `/jobs?retry=1`. It is data, not a setting of a test runner. */
const QUERY = /(?:\?|(?<!&)&)[\w-]+=[^&\s]*/g
const ACTION = /\buses:\s*[\w.-]+\/retry@/i
const OFF = /^(?:false|null|undefined)$/
const TOKEN_OFF = /^(?:false|none|null|nil)$/i

/** The retry count in `expr`: 0 when off, `null` when it is not a plain number. */
const count = (expr: string): number | null => (OFF.test(expr.trim()) ? 0 : numberOf(expr))

/** What `pattern` matches in text of a line; `whole` is the line as its key reads it. */
const matched = (
  text: string,
  line: DiffLine,
  pattern: RegExp,
  whole = line.text,
  value = /^/,
): Entry[] =>
  textSettings(text, pattern)
    .filter(({ expr }) => value.test(expr))
    .map(({ name, expr }) => ({
      key: `${name} ${textKey(whole, pattern)}`,
      name: name.toLowerCase(),
      value: count(expr),
      line,
    }))

/** What a string sets: a flag, a variable, or a named count that is a number or comes from a variable. */
function stringRetries(text: string, line: DiffLine, whole: string): Entry[] {
  const named = matched(
    text.replace(VARIABLE, '').replace(QUERY, ''),
    line,
    KEYED,
    whole,
    /^\s*["']?\d+["']?\s*$|\$/,
  )
  return [...matched(text, line, FLAG, whole), ...matched(text, line, VARIABLE, whole), ...named]
}

/** What the text of a line may set. It may be a comment or data, so the classifier is asked about a match. */
function textRetries(line: DiffLine, text = line.text): Entry[] {
  const found = [KEYED, FLAG].flatMap((pattern) => matched(text, line, pattern, text))
  if (ACTION.test(text)) found.push({ key: 'action', value: null, line })
  return found.map((entry) => ({ ...entry, cut: true }))
}

const tokenSettings = settingsNamed(NAME)

/** What a line read as tokens sets. Which settings are a test's is for the classifier to say. */
const tokenRetries = (path: string, line: DiffLine): Entry[] | undefined =>
  onTokens(path, line, (reading) => {
    const settings = tokenSettings(reading, line.at)
    const key = tokenKey(
      reading,
      line,
      settings.flatMap(({ value }) => value),
    )
    return [
      ...settings
        .filter(({ row, value }) => tokenSetsOn(line, row, value[0]))
        .map(({ name, value }) => ({
          key: `${name} ${key}`,
          name: name.toLowerCase(),
          value: TOKEN_OFF.test(value.map(({ text }) => text).join(' ')) ? 0 : tokenNumber(value),
          line,
        })),
      ...stringsOn(reading, line.at).flatMap((text) => stringRetries(text, line, line.text)),
    ].map((entry) => ({ ...entry, cut: true }))
  })

const retriesIn = perTree((tree) => [
  ...settingsIn(tree, NAME),
  ...callsIn(tree)
    .filter((call) => CALL.test(calleeOf(call)) && argumentsOf(call).length > 0)
    .map((call) => ({ name: 'retry', value: argumentsOf(call)[0]!, owner: calleeRow(call) })),
])

function codeRetries(path: string, line: DiffLine): Entry[] {
  const tree = treeOf(path, line.side)
  if (isUnreadLine(tree, line.at)) return textRetries(line)
  const here = retriesIn(tree).filter(({ value, owner }) => setsOn(line, value, owner))
  const key = lineKey(
    tree,
    line,
    here.map(({ value }) => value),
  )
  return [
    ...here.map(({ name, value }) => ({
      key: `${name} ${keyOn(line, value, key)}`,
      value: OFF.test(value.text()) ? 0 : numberIn(value),
      line,
    })),
    ...stringsIn(tree, line.at).flatMap((text) =>
      stringRetries(text, line, lineKey(tree, line, [])),
    ),
  ]
}

/**
 * Every added retry or raised retry count; a count of zero or a lower one is not a hit, except in
 * text no parser read with a comment after it, where the count cannot be read. A hit is `uncertain`, for the
 * classifier, only on a line that is not read as JavaScript or TypeScript.
 */
export function retryHits(file: DiffFile): Hit[] {
  // A policy file is never asked about: a classifier cannot clear a change to what decides a merge.
  const ask = isProtectedPath(file.path) ? 'never' : 'cut'
  const entriesOf = (line: DiffLine) =>
    isCode(file.path)
      ? codeRetries(file.path, line)
      : (tokenRetries(file.path, line) ?? textRetries(line, settingText(file.path, line)))
  return changeHits(file, 'adds a retry', entriesOf, '', ask)
}
