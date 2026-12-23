import { fenceMask } from './body-text.js'

/** First line of the `gh event listen` hint that `gh` prints on stderr, for a pull request or its checks. */
const HINT_RE = /^hint: if you need to wait for (?:the checks of )?this pull request\b/
/** The lines under it: the suggested command and its notes. */
const HINT_DETAIL_RE = /^(?: {4}gh event listen | {2}- )/

/** Whether `body` carries the hint outside fenced code blocks. */
export function hasGhHint(body: string): boolean {
  const lines = body.split('\n')
  const mask = fenceMask(lines)
  return lines.some((line, i) => !mask[i] && HINT_RE.test(line))
}

/** `body` without any hint outside fenced code blocks, or the blank line each one leaves doubled. */
export function removeGhHint(body: string): string {
  const lines = body.split('\n')
  const mask = fenceMask(lines)
  const out: string[] = []
  let i = 0
  while (i < lines.length) {
    if (mask[i] || !HINT_RE.test(lines[i]!)) {
      out.push(lines[i]!)
      i++
      continue
    }
    i++
    while (i < lines.length && HINT_DETAIL_RE.test(lines[i]!)) i++
    if ((out.at(-1) ?? '').trim() === '' && lines[i]?.trim() === '') i++
  }
  return out.join('\n')
}
