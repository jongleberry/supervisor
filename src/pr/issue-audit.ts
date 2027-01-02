import { stripCodeFences } from './body-text.js'

/** The one list of reasons a keep-open marker may give. */
export const KEEP_OPEN_CLASSIFICATIONS = [
  'evidence-gated',
  'live-credential-required',
  'locally-actionable',
  'unrelated',
] as const

export interface Dispositions {
  /** Issues the description closes, as lowercase `owner/repo#N`. */
  closes: Set<string>
  /** Issues named by `Refs`/`Part of` in the `## Related issues` section. */
  refs: Set<string>
  /** Issues with a valid keep-open marker. */
  keepOpen: Set<string>
}

const KEY = '(?:([\\w.-]+\\/[\\w.-]+))?#([1-9]\\d{0,9})'
const REF = '(?:[\\w.-]+\\/[\\w.-]+)?#[1-9]\\d{0,9}\\b'
const CLOSING_RE = new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+${KEY}\\b`, 'gi')
// A `Refs` line may name several issues: `Refs #11, #12 and #13`. One explanation covers them all.
const REFS_RE = new RegExp(`\\b(?:refs?|part of)\\s+(${REF}(?:\\s*(?:,|&|and)\\s*${REF})*)`, 'gi')
const REF_RE = new RegExp(KEY, 'g')
// Each alternative takes a whole URL or word, so a long one is read once. Of the three, only a word
// holds neither `:` nor `#`.
const URL_REF_OR_WORD_RE = /https?:\/\/\S+|(?:[\w.-]+\/[\w.-]+)?#\d+|(?:(?!https?:\/\/)[\w.-])+/g
// A `Refs` left in the text after a reference is the next reference's introducer, not an explanation.
const INTRODUCER_RE = /\b(?:refs?|part of)\b/gi
// Takes a marker that never closes to the end too, so the rest is read once.
const MARKER_RE = new RegExp(
  `<!--\\s*issue-audit:\\s*keep-open\\s+${KEY}\\s+because\\s+([\\w-]+):([\\s\\S]*?)(-->|$)`,
  'gi',
)

/** Lowercase `owner/repo#N`; a bare `#N` belongs to `repository`. */
export function issueKey(repository: string, number: number | string, repo?: string): string {
  return `${(repo ?? repository).toLowerCase()}#${number}`
}

function stripInlineCode(text: string): string {
  // A span closes on a run of the same length, so a shorter run of backticks can sit inside it.
  // It may run across lines, but not across a blank line, which ends the paragraph.
  return text.replace(/(?<!`)(`+)(?!`)(?:(?!\n[^\S\n]*\n)[\s\S])*?(?<!`)\1(?!`)/g, '')
}

function relatedIssuesSection(text: string): string {
  const lines: string[] = []
  let inSection = false
  for (const line of text.split('\n')) {
    if (/^##\s/.test(line)) inSection = /^##\s+related issues\s*$/i.test(line)
    else if (inSection) lines.push(line)
  }
  return lines.join('\n')
}

/** Other issue references and URLs are not an explanation of the one before them. */
function withoutOtherRefs(text: string): string {
  return text.replace(URL_REF_OR_WORD_RE, (found) => {
    if (!/^https?:/.test(found)) return found.includes('#') ? '' : found
    const afterRef = found.replace(/^\S*\/(?:issues|pull)\/\d+/, '')
    return afterRef === found ? found : withoutOtherRefs(afterRef)
  })
}

/** True when text follows a `Refs` on its line or on its indented continuation lines. */
function explained(rest: string, following: string[]): boolean {
  const words = (text: string) =>
    /[\p{L}\p{N}]/u.test(withoutOtherRefs(text).replace(INTRODUCER_RE, ''))
  if (words(rest)) return true
  for (const line of following) {
    if (!/^[ \t]+\S/.test(line) || /^\s*[-*+]\s/.test(line)) return false
    if (words(line)) return true
  }
  return false
}

/**
 * Reads how a description dispositions issues. Text in a code fence or inline code never counts,
 * and `Refs` and `Part of` count only in the related-issues section outside HTML comments, and
 * only with an explanation on the same line or an indented continuation line. Other issue
 * references do not explain: in `Refs #11, #12` neither issue is explained, while
 * `Refs #11, #12: both deferred` explains both.
 */
export function parseDispositions(body: string, repository: string): Dispositions {
  const clean = stripInlineCode(stripCodeFences(body))
  // An unclosed comment is taken whole and put back, so many of them are read once.
  const visible = clean.replace(/<!--[\s\S]*?(-->|$)/g, (text, end) => (end === '' ? text : ''))
  const closes = new Set<string>()
  for (const m of visible.matchAll(CLOSING_RE)) closes.add(issueKey(repository, m[2]!, m[1]))
  const refs = new Set<string>()
  const related = relatedIssuesSection(visible).split('\n')
  related.forEach((line, index) => {
    for (const m of line.matchAll(REFS_RE)) {
      if (!explained(line.slice(m.index + m[0].length), related.slice(index + 1))) continue
      for (const ref of m[1]!.matchAll(REF_RE)) refs.add(issueKey(repository, ref[2]!, ref[1]))
    }
  })
  const keepOpen = new Set<string>()
  for (const m of clean.matchAll(MARKER_RE)) {
    if (m[5] === '') continue
    const valid =
      (KEEP_OPEN_CLASSIFICATIONS as readonly string[]).includes(m[3]!.toLowerCase()) &&
      m[4]!.trim() !== ''
    if (valid) keepOpen.add(issueKey(repository, m[2]!, m[1]))
  }
  return { closes, refs, keepOpen }
}
