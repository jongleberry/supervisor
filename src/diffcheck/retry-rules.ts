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
import { changeHits, isComment, type Entry } from './compare.js'
import { isProtectedPath } from '../policy/protected.js'
import { isCode, perTree, treeOf } from './syntax.js'
import { numberOf, textKey, textSettings, uncommented } from './text-settings.js'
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

/** The retry count in `expr`: 0 when off, `null` when it is not a plain number. */
const count = (expr: string): number | null => (OFF.test(uncommented(expr)) ? 0 : numberOf(expr))

const matched = (text: string, line: DiffLine, pattern: RegExp, value = /^/): Entry[] =>
  textSettings(text, pattern)
    .filter(({ expr }) => value.test(expr))
    .map(({ name, expr }) => ({
      key: `${name} ${textKey(line.text, pattern)}`,
      value: count(expr),
      line,
    }))

/** What a string sets: a flag, a variable, or a named count that is a number or comes from a variable. */
function stringRetries(text: string, line: DiffLine): Entry[] {
  const named = matched(
    text.replace(VARIABLE, '').replace(QUERY, ''),
    line,
    KEYED,
    /^\s*["']?\d+["']?\s*$|\$/,
  )
  return [...matched(text, line, FLAG), ...matched(text, line, VARIABLE), ...named]
}

function textRetries(line: DiffLine): Entry[] {
  if (isComment(line.text)) return []
  const text = uncommented(line.text)
  const found = [KEYED, FLAG].flatMap((pattern) => matched(text, line, pattern))
  return ACTION.test(text) ? [...found, { key: 'action', value: null, line }] : found
}

const retriesIn = perTree((tree) => [
  ...settingsIn(tree, NAME),
  ...callsIn(tree)
    .filter((call) => CALL.test(calleeOf(call)) && argumentsOf(call).length > 0)
    .map((call) => ({ name: 'retry', value: argumentsOf(call)[0]!, owner: calleeRow(call) })),
])

function codeRetries(path: string, line: DiffLine): Entry[] {
  const tree = treeOf(path, line.side)
  // Text that could not be parsed may be a comment or data, so the classifier is asked about a match.
  if (isUnreadLine(tree, line.at))
    return textRetries(line).map((entry) => ({ ...entry, cut: true }))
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
    ...stringsIn(tree, line.at).flatMap((text) => stringRetries(text, line)),
  ]
}

/**
 * Every added retry or raised retry count; a count of zero or a lower one is not a hit. A hit is
 * `uncertain`, for the classifier, only on a line of source code that could not be parsed.
 */
export function retryHits(file: DiffFile): Hit[] {
  // A policy file is never asked about: a classifier cannot clear a change to what decides a merge.
  const ask = isProtectedPath(file.path) ? 'never' : 'cut'
  const entriesOf = (line: DiffLine) =>
    isCode(file.path) ? codeRetries(file.path, line) : textRetries(line)
  return changeHits(file, 'adds a retry', entriesOf, '', ask)
}
