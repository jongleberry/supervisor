import { fenceMask } from './body-text.js'
import { PROVENANCE_END_MARKER, PROVENANCE_MARKER } from './provenance.js'

const SUMMARY_RE = /<summary>\s*Provenance\s*<\/summary>/i
const DETAILS_END_RE = /<\/details>/i

const isLine = (line: string, marker: string): boolean => line.replace(/\r$/, '') === marker

/**
 * The line spans (markers included) of every complete supervisor provenance section in `lines`,
 * found in one pass over the original markers. A closing marker pairs with the latest opening
 * marker before it; an opening marker followed by another opening marker stays unmatched, and a
 * closing marker with no opener is stray. Lines in fenced code blocks never count.
 */
function findSections(lines: string[]): Array<{ start: number; end: number }> {
  const mask = fenceMask(lines)
  const spans: Array<{ start: number; end: number }> = []
  let open = -1
  for (const [i, line] of lines.entries()) {
    if (mask[i]) continue
    if (isLine(line, PROVENANCE_MARKER)) open = i
    else if (open !== -1 && isLine(line, PROVENANCE_END_MARKER)) {
      spans.push({ start: open, end: i })
      open = -1
    }
  }
  return spans
}

/** The section's text from the opening marker through its last field line, or undefined. */
export function extractProvenanceSection(body: string): string | undefined {
  const lines = body.split('\n')
  const span = findSections(lines)[0]
  return span === undefined
    ? undefined
    : lines
        .slice(span.start, span.end)
        .map((line) => line.replace(/\r$/, ''))
        .join('\n')
}

/**
 * `body` without any complete supervisor provenance section (opening marker through closing
 * marker), however many there are. A stray marker with no closing marker is left in, so
 * validation rejects it.
 */
export function removeProvenanceSection(body: string): string {
  return replaceSections(body.split('\n'), []).join('\n')
}

/** `lines` with the first complete section replaced by `section` and the others dropped. */
function replaceSections(lines: string[], section: string[]): string[] {
  const out: string[] = []
  let next = 0
  for (const [n, span] of findSections(lines).entries()) {
    out.push(...lines.slice(next, span.start), ...(n === 0 ? section : []))
    next = span.end + 1
  }
  return [...out, ...lines.slice(next)]
}

/**
 * Puts `section` (opening marker through closing marker) in `body`: replaces the first complete
 * section in place and drops any further ones, else adds it inside the body's own `Provenance`
 * details block, else appends a new one. Fenced code blocks are never touched.
 */
export function applyProvenanceSection(body: string, section: string): string {
  const lines = body.split('\n')
  const sectionLines = section.split('\n')
  if (findSections(lines).length > 0) return replaceSections(lines, sectionLines).join('\n')
  const mask = fenceMask(lines)
  const summary = lines.findIndex((line, i) => !mask[i] && SUMMARY_RE.test(line))
  const close =
    summary === -1
      ? -1
      : lines.findIndex((line, i) => i > summary && !mask[i] && DETAILS_END_RE.test(line))
  if (close !== -1) {
    let end = close
    while (lines[end - 1]!.trim() === '') end--
    lines.splice(end, close - end, '', ...sectionLines, '')
    return lines.join('\n')
  }
  const block = `<details>\n<summary>Provenance</summary>\n\n${section}\n\n</details>\n`
  const trimmed = body.trimEnd()
  return trimmed === '' ? block : `${trimmed}\n\n${block}`
}

/** One `- <name>: <value>` line of a section's text. */
export function sectionField(section: string, name: string): string {
  return new RegExp(`^- ${name}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(section)?.[1] ?? ''
}

/** The session and role a body's provenance section claims, when it names an author or shepherd. */
export function bodyClaim(body: string): { session: string; role: string } | null {
  const section = extractProvenanceSection(body)
  if (section === undefined) return null
  const role = sectionField(section, 'role')
  const session = sectionField(section, 'session')
  return (role === 'author' || role === 'shepherd') && session !== '' ? { session, role } : null
}
