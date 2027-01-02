/** The first non-empty line of some output, trimmed and capped, so a detail is always one line. */
export function firstLine(text: string): string {
  const line = text.split('\n').find((entry) => entry.trim() !== '') ?? ''
  return line.trim().slice(0, 200)
}
