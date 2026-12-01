import { PROVENANCE_END_MARKER, PROVENANCE_MARKER } from './provenance.js'

const SUMMARY_RE = /<summary>\s*Provenance\s*<\/summary>/i
const DETAILS_END_RE = /<\/details>/i

const isLine = (line: string, marker: string): boolean => line.replace(/\r$/, '') === marker

/** The line span (markers included) of the supervisor provenance section in `lines`, if any. */
function findSection(lines: string[]): { start: number; end: number } | undefined {
  const start = lines.findIndex((line) => isLine(line, PROVENANCE_MARKER))
  if (start === -1) return undefined
  const end = lines.findIndex((line, i) => i > start && isLine(line, PROVENANCE_END_MARKER))
  return end === -1 ? undefined : { start, end }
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
 * Puts `section` (opening marker through closing marker) in `body`: replaces the existing section
 * in place, else adds it inside the body's own `Provenance` details block, else appends a new one.
 */
export function applyProvenanceSection(body: string, section: string): string {
  const lines = body.split('\n')
  const span = findSection(lines)
  const sectionLines = section.split('\n')
  if (span !== undefined) {
    lines.splice(span.start, span.end - span.start + 1, ...sectionLines)
    return lines.join('\n')
  }
  const summary = lines.findIndex((line) => SUMMARY_RE.test(line))
  const close =
    summary === -1 ? -1 : lines.findIndex((line, i) => i > summary && DETAILS_END_RE.test(line))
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
