import { maskSecrets } from './secrets.js'

const MAX_EVIDENCE = 100_000
const BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/
const END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/

// A hunk can start and end inside a PEM block. Mask standalone encoded rows
// even when neither boundary is visible.
const ENCODED_ROW = /^[+ -]\s*[A-Za-z0-9+/]{48,76}={0,2}\s*$/

/** The last row of a key can be shorter. */
const SHORT_ROW = /^[+ -]\s*[A-Za-z0-9+/]+={0,2}\s*$/

/** What a classifier is shown, or why it cannot be shown the change. */
export type Evidence = { patch: string } | { unshown: string }

/**
 * A diff with its secrets masked, whole: diff signs, hunk boundaries and line counts stay. Masking a key
 * hides every line between its markers, so a changed line there that is not part of the key would go
 * unseen. Such a diff cannot be shown, nor can one that is too long.
 */
export function evidenceOf(diff: string): Evidence {
  if (diff.length > MAX_EVIDENCE) return { unshown: `its diff is ${diff.length} characters long` }
  const lines = diff.split('\n')
  const shown = [...lines]
  const hidden = new Set<number>()
  let start = 0
  let inside = false
  for (const [i, line] of lines.entries()) {
    if (line.startsWith('diff --git ')) {
      start = i + 1
      inside = false
    }
    if (line.startsWith('@@ ') && !inside) start = i + 1
    const end = END.test(line)
    if (BEGIN.test(line)) inside = true
    if (end && !inside) {
      // Only the tail is present. Hide preceding data back to the file or previous key.
      for (let j = start; j < i; j++) hidden.add(j)
    }
    if (inside || end || ENCODED_ROW.test(line)) hidden.add(i)
    else shown[i] = maskSecrets(line)
    if (end) {
      inside = false
      start = i + 1
    }
  }
  // A short row counts as key text only between a full row and the end of the key.
  const isLastRow = (i: number): boolean =>
    SHORT_ROW.test(lines[i]!) && ENCODED_ROW.test(lines[i - 1]!) && END.test(lines[i + 1]!)
  for (const i of hidden) {
    const line = lines[i]!
    const isKey = [ENCODED_ROW, BEGIN, END].some((row) => row.test(line)) || isLastRow(i)
    if (/^[+-]/.test(line) && !isKey) return { unshown: 'a changed line is next to a private key' }
    shown[i] = /^[+ -]/.test(line) ? `${line[0]}[redacted]` : maskSecrets(line)
  }
  return { patch: shown.join('\n') }
}
