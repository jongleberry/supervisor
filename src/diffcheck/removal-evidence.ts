import { maskSecrets } from './secrets.js'

const MAX_REMOVAL_DIFF = 100_000
const BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/
const END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/

// A hunk can start and end inside a PEM block. Mask standalone encoded rows
// even when neither boundary is visible.
const ENCODED_ROW = /^[+ -]\s*[A-Za-z0-9+/]{48,76}={0,2}\s*$/

export function removalOpener(text: string): string {
  return BEGIN.test(text) || END.test(text) ? '[redacted]' : maskSecrets(text)
}

/** Preserve diff signs, hunk boundaries and line counts across multiline redactions. */
export function removalEvidence(diff: string): string | undefined {
  if (diff.length > MAX_REMOVAL_DIFF) return undefined
  const lines = diff.split('\n')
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
      for (let j = start; j < i; j++) lines[j] = hideContent(lines[j]!)
    }
    lines[i] = inside || end || ENCODED_ROW.test(line) ? hideContent(line) : maskSecrets(line)
    if (end) {
      inside = false
      start = i + 1
    }
  }
  return lines.join('\n')
}

function hideContent(line: string): string {
  return /^[+ -]/.test(line) ? line[0] + '[redacted]' : maskSecrets(line)
}
