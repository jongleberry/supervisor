import { changeHits, type Entry } from './compare.js'
import { closesTestCall } from './opener.js'
import { namedTimeouts, positional } from './timeout-value.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** The runner's own timeout setters; a bare `setTimeout` is a timer, not a test timeout. */
const TIMER = /(?<!\b(?:jest|vi|vitest)\.)\b(?:set|clear)Timeout\b/g
const COMMENT = /^\s*(?:\/\/|#|\*|\/\*)/
/** A string that is the first argument of a call, such as a test title: `it('timeout 5', fn)`. */
const TITLE = /([\w)])\s*\(\s*(['"`])(?:\\.|(?!\2).)*\2/g

/** A line without its test titles, trailing comment and timers: what is left can set a timeout. */
export function code(text: string): string {
  return text
    .replace(TITLE, (_, before: string, quote: string) => `${before}(${quote}${quote}`)
    .replace(/\s(?:#|\/\/).*$/, '')
    .replace(TIMER, '')
}

export const isComment = (text: string) => COMMENT.test(text)

/** The timeouts a line sets: a test call's last argument, else its named settings. */
function entriesOf(line: DiffLine, testFile: boolean): Entry[] {
  if (isComment(line.text)) return []
  const text = code(line.text)
  const last = testFile ? positional(text) : undefined
  if (last && (!last.closing || closesTestCall(line))) {
    return [{ key: '#positional', value: last.value, line }]
  }
  return namedTimeouts(text).map(({ key, value }) => ({ key, value, line }))
}

/**
 * Fails safe: every changed timeout is a hit unless a removed timeout of the same kind proves it stayed
 * the same or went down. An unreadable value, a new timeout and an unpaired one are all hits.
 */
export function timeoutHits(file: DiffFile, testFile: boolean): Hit[] {
  return changeHits(file, 'raises a timeout', (line) => entriesOf(line, testFile), 'was: none')
}
