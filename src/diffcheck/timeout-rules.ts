import { changeHits, isComment, type Entry } from './compare.js'
import { normalize } from './code-lines.js'
import { isProtectedPath } from '../policy/protected.js'
import { isCode } from './syntax.js'
import { numberOf, textKey, textSettings } from './text-settings.js'
import { codeTimeouts, FLAG, SETTER } from './timeout-code.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** A timeout's name and what follows it: `timeout-minutes: 5`, `timeout=5`, `SetTimeout(5)`. */
const KEYED =
  /((?<![\w-])(?!--)[\w-]*timeout(?!\w*(?:error|exception))[\w-]*)(['"]?\s*[:=(]\s*|\s+(?=\d))([^,;})\]]*)/gi

/** A timeout of 0 disables the timeout: it is the largest one. */
const limit = (value: number | null): number | null => (value === 0 ? Infinity : value)

/** The timeouts a line of configuration, of a command or of a language ast-grep does not read here sets. */
function textTimeouts(line: DiffLine): Entry[] {
  if (isComment(line.text)) return []
  const flags = textSettings(line.text, FLAG).map(({ name, expr }) => ({
    key: `${name} ${textKey(line.text, FLAG)}`,
    value: limit(numberOf(expr)),
    line,
  }))
  const key = textKey(line.text, KEYED)
  const keyed = textSettings(line.text, KEYED).flatMap(
    ({ name, separator, expr, rest }): Entry[] => {
      const entry = { key: `${name.toLowerCase()} ${key}`, line }
      if (!separator.endsWith('(') || SETTER.test(name)) {
        return [{ ...entry, value: limit(numberOf(expr)) }]
      }
      // Which argument is the timeout of `with_timeout(fn, 60)` is for the classifier to read.
      // Its numbers are left out of the key, so the classifier is shown the call it replaces.
      const call = `${name.toLowerCase()} ${normalize(line.text.replace(/\d[\d_.]*/g, '#'))}`
      return /\d/.test(rest) ? [{ key: call, line, value: null, cut: true }] : []
    },
  )
  return [...flags, ...keyed]
}

/**
 * Every changed timeout is a hit unless a removed timeout of the same kind proves it stayed the same or
 * went down. A hit is `uncertain`, for the classifier, when the code around it is outside the hunk or could not
 * be read, or when the timeout is new and its value is readable or may be test data. Every other hit escalates.
 */
export function timeoutHits(file: DiffFile, testFile: boolean): Hit[] {
  // A policy file is never asked about: a classifier cannot clear a change to what decides a merge.
  const ask = !isProtectedPath(file.path)
  const entriesOf = (line: DiffLine) =>
    isCode(file.path) ? codeTimeouts(file.path, line, testFile) : textTimeouts(line)
  return changeHits(file, 'raises a timeout', entriesOf, 'was: none', ask)
}
