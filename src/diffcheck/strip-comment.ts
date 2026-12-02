/**
 * A line without its trailing `#` or `//` comment. A marker counts only after whitespace and outside a
 * string: `name: 'a // b', testTimeout: 600000` keeps its timeout. Fails safe: a line whose quotes do not
 * close before a marker is ambiguous, so it is kept whole and nothing after the marker is dropped.
 */
export function stripComment(text: string): string {
  let quote = ''
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!
    if (quote) {
      if (char === '\\') at++
      else if (char === quote) quote = ''
    } else if (char === "'" || char === '"' || char === '`') quote = char
    else if ((char === '#' || text.startsWith('//', at)) && at > 0 && /\s/.test(text[at - 1]!)) {
      return text.slice(0, at - 1)
    }
  }
  return text
}
