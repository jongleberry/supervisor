import { changeHits, type Entry } from './compare.js'
import { blank, numberOf } from './timeout-value.js'
import { code, isComment } from './timeout-rules.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

const KEY =
  /(?<![\w-])(?:retries|retry|retryTimes|maxRetries|max_retries|max[-_]attempts|reruns?|rerunFailures?)\b['"]?\s*[:=]\s*([^,;})\]]*)/gi
const CALL = /\bretry(?:Times)?\s*\(\s*([^,;)]*)/gi
const FLAG = /--(?:retries|reruns?|retry)\b(?:[= ]\s*([^\s"',;]+))?/gi
const ACTION = /\buses:\s*[\w.-]+\/retry@/i

/** The retry count in `expr`: 0 when off, `null` when it is not a plain number. */
function count(expr = ''): number | null {
  const text = expr.replace(/\s(?:#|\/\/).*$/, '').trim()
  return /^(false|null|undefined)$/.test(text) ? 0 : numberOf(text)
}

function entriesOf(line: DiffLine): Entry[] {
  if (isComment(line.text)) return []
  const text = code(line.text)
  const found = [KEY, CALL, FLAG].flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match) => ({
      key: blank(text, match.index + match[0].length, match[1] ?? ''),
      value: count(match[1]),
    })),
  )
  if (ACTION.test(text)) found.push({ key: blank(text, text.length, ''), value: null })
  return found.map(({ key, value }) => ({ key, value, line }))
}

/** Every added retry or raised retry count; a count of zero or a lower one is not a hit. */
export function retryHits(file: DiffFile): Hit[] {
  return changeHits(file, 'adds a retry', entriesOf)
}
