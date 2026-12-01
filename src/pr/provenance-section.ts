import { fenceMask } from './body-text.js'
import { PROVENANCE_END_MARKER, PROVENANCE_MARKER } from './provenance.js'

const SUMMARY_RE = /<summary>\s*Provenance\s*<\/summary>/i
const DETAILS_END_RE = /<\/details>/i

const isLine = (line: string, marker: string): boolean => line.replace(/\r$/, '') === marker

/**
 * The line span (markers included) of the first complete supervisor provenance section in `lines`,
 * if any. Lines in fenced code blocks never count. An opening marker followed by another opening
 * marker before a closing one stays unmatched: the later section is the one that closes.
 */
function findSection(lines: string[]): { start: number; end: number } | undefined {
  const mask = fenceMask(lines)
  let open = -1
  for (const [i, line] of lines.entries()) {
    if (mask[i]) continue
    if (isLine(line, PROVENANCE_MARKER)) open = i
    else if (open !== -1 && isLine(line, PROVENANCE_END_MARKER)) return { start: open, end: i }
  }
  return undefined
}

/** The section's text from the opening marker through its last field line, or undefined. */
export function extractProvenanceSection(body: string): string | undefined {
  const lines = body.split('\n')
  const span = findSection(lines)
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
  const lines = body.split('\n')
  for (let span = findSection(lines); span !== undefined; span = findSection(lines)) {
    lines.splice(span.start, span.end - span.start + 1)
  }
  return lines.join('\n')
}

/**
 * Puts `section` (opening marker through closing marker) in `body`: replaces the first complete
 * section in place and drops any further ones, else adds it inside the body's own `Provenance`
 * details block, else appends a new one. Fenced code blocks are never touched.
 */
export function applyProvenanceSection(body: string, section: string): string {
  const lines = body.split('\n')
  const span = findSection(lines)
  const sectionLines = section.split('\n')
  if (span !== undefined) {
    const kept = [...lines.slice(0, span.start), ...sectionLines]
    if (span.end + 1 < lines.length) {
      kept.push(removeProvenanceSection(lines.slice(span.end + 1).join('\n')))
    }
    return kept.join('\n')
  }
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
