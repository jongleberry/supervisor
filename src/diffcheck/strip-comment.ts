/**
 * A line without its trailing `#` or `//` comment. A marker counts only after whitespace and outside a
 * string: `name: 'a // b', testTimeout: 600000` keeps its timeout. Fails safe: a line whose quotes do not
 * close before a marker, or that has a quote right after a letter or digit, is ambiguous, so it is kept
 * whole and nothing after the marker is dropped.
 */
export function stripComment(text: string): string {
  let quote = ''
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!
    if (quote) {
      if (char === '\\') at++
      else if (char === quote) quote = ''
    } else if (char === "'" || char === '"' || char === '`') {
      // A quote glued to a word (`it's`, `don't`) may be an apostrophe: it could pair with a later real
      // quote and hide a marker, so the line is ambiguous and kept whole.
      if (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1]!)) return text
      quote = char
    } else if ((char === '#' || text.startsWith('//', at)) && at > 0 && /\s/.test(text[at - 1]!)) {
      return text.slice(0, at - 1)
    }
  }
  return text
}
