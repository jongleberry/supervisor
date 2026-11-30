// Not a JavaScript parser: it reads the common forms of a `const a = 1, b = 2` list from the
// text of one diff line at a time. Known limits: a `<` that is a comparison (`a<b, c = 1`) reads
// as a generic and hides later declarators; a block comment or a regex literal that spans lines
// is not understood; a declarator list continues onto the next line only after a trailing comma
// or inside an open bracket or string.

const STRING_OR_COMMENT_RE =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(?<=[=(,:[!&|?{};]\s*|=>\s*|^\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[a-z]*|\/\/.*|\/\*[\s\S]*?\*\//g

/**
 * The text without `//` and `/* *\/` comments; comment markers inside strings stay. A regex
 * literal (a `/` where an expression starts) becomes `0`, so its `//`, quotes and commas read as
 * nothing.
 */
export function stripComments(text: string): string {
  return text.replace(
    STRING_OR_COMMENT_RE,
    (all, quoted: string | undefined) => quoted ?? (/^\/[/*]/.test(all) ? ' ' : '0'),
  )
}

/** Where a declarator scan stands at the end of a line. */
export interface DeclScan {
  depth: number
  angle: number
  quote: string
  /** A top-level comma ended the text, so the next declarator name is still to come. */
  expectName: boolean
  /** The depth inside a destructured declarator's own brackets, 0 outside one. */
  pattern: number
}

export function freshScan(): DeclScan {
  return { depth: 0, angle: 0, quote: '', expectName: false, pattern: 0 }
}

// A declarator may carry a type or initializer, or stand bare before the next `,` or `;`.
const NAME_RE = /^([\w$]+)\s*(?:[=:,;]|$)/

/** The index of the quote that closes a string already open at the start of `line`, or -1. */
function closingQuote(line: string, quote: string): number {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === quote) return i
  }
  return -1
}

/**
 * The names after the first in `export const a = 1, b = 2`: those after a top-level comma, and
 * the scan to resume on the next line (null once the statement ends at a top-level `;`, or on a
 * line that is neither inside a bracket or string nor ends on a comma).
 */
export function readDeclarators(
  line: string,
  scan: DeclScan,
): { names: string[]; scan: DeclScan | null; unread: boolean } {
  const names: string[] = []
  let unread = false
  let { depth, angle, quote, expectName, pattern } = scan
  let text = line
  if (quote !== '') {
    // The line starts inside a string: its `//` or `/*` is text, so skip to the closing quote
    // before stripping comments from the rest.
    const end = closingQuote(line, quote)
    if (end === -1) return { names, scan, unread }
    quote = ''
    text = line.slice(end + 1)
  }
  const rest = stripComments(text)
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i]!
    if (quote !== '') {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    let opensPattern = false
    if (expectName && depth === 0 && angle === 0 && !/\s/.test(ch)) {
      const next = NAME_RE.exec(rest.slice(i))
      if (next) names.push(next[1]!)
      // A destructured declarator has no single name to report.
      else {
        unread = true
        opensPattern = '{['.includes(ch)
      }
      expectName = false
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if ('([{'.includes(ch)) {
      depth++
      if (opensPattern || pattern > 0) pattern++
    } else if (')]}'.includes(ch)) {
      depth--
      if (pattern > 0) pattern--
    }
    // `<` opens a generic only when it follows a name or `>`; `=>` is an arrow, not a close.
    else if (ch === '<' && /[\w$>]/.test(rest.charAt(i - 1))) angle++
    else if (ch === '>' && angle > 0 && rest[i - 1] !== '=') angle--
    else if (ch === ';' && depth === 0 && angle === 0) return { names, scan: null, unread }
    else if (ch === ',' && depth === 0 && angle === 0) expectName = true
  }
  const carries = quote !== '' || depth > 0 || angle > 0 || expectName
  return { names, scan: carries ? { depth, angle, quote, expectName, pattern } : null, unread }
}
