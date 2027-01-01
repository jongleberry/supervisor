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
const VARIABLE = new RegExp(`(?<=^|[\\s'"\`])(${NAMES})(=)(\\d+)`, 'gi')
const ACTION = /\buses:\s*[\w.-]+\/retry@/i
const OFF = /^(?:false|null|undefined)$/

/** The retry count in `expr`: 0 when off, `null` when it is not a plain number. */
const count = (expr: string): number | null => (OFF.test(uncommented(expr)) ? 0 : numberOf(expr))

const matched = (text: string, line: DiffLine, pattern: RegExp): Entry[] =>
  textSettings(text, pattern).map(({ name, expr }) => ({
    key: `${name} ${textKey(line.text, pattern)}`,
    value: count(expr),
    line,
  }))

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
  // No classifier reads retries, so text that could not be parsed is matched and escalates.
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
      [FLAG, VARIABLE].flatMap((pattern) => matched(text, line, pattern)),
    ),
  ]
}

/** Every added retry or raised retry count; a count of zero or a lower one is not a hit. */
export function retryHits(file: DiffFile): Hit[] {
  return changeHits(file, 'adds a retry', (line) =>
    isCode(file.path) ? codeRetries(file.path, line) : textRetries(line),
  )
}
