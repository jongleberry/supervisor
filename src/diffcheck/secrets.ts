import type { CheckName, DiffFile, DiffLine, Hit } from './types.js'

/** Every pattern that marks a secret on a line; the rules and the masking share them. */
export const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/
export const SECRET_TOKEN =
  /\b(gh[pousr]_[A-Za-z0-9]{36,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_\w{16,})/
/** No leading boundary, so `GITHUB_TOKEN` and `apiToken` match; the bounded suffix keeps the scan linear. */
export const SECRET_LITERAL =
  /(secret|password|passwd|api[_-]?key|token)\w{0,64}['"]?\s*[:=]\s*['"][^'"\s]{12,}['"]/i

/**
 * An unquoted `NAME_PASSWORD=value` assignment in a shell line or `.env` file. PASSWORD, SECRET and
 * TOKEN may end any upper-case name (`PGPASSWORD`); KEY must be the whole name or follow `_`, so
 * `MONKEY` is not a hit. The value does not start with `$` (a reference), a quote (SECRET_LITERAL's)
 * or `=` (a comparison). It runs to the end of the shell word: quoted segments, spaces inside them
 * included, are part of it. It is 8 or more characters, or has a quoted space in its first word. A
 * backslash-escaped space is not followed. Each quote opens at most one scan to the next one, and the
 * name prefix is bounded, so the scan stays linear.
 */
export const SECRET_ASSIGN =
  /\b(?:[A-Z0-9_]{0,64}(?:PASSWORD|SECRET|TOKEN)|(?:[A-Z0-9_]{0,63}_)?KEY)=(?=\S{8}|[^\s'"`]*['"][^'"\n]*\s)[^\s$'"`=](?:[^\s'"`]|'[^'\n]*'|"[^"\n]*"|['"`])*/

const MASKED = [PRIVATE_KEY, SECRET_TOKEN, SECRET_LITERAL, SECRET_ASSIGN].map(
  (pattern) => new RegExp(pattern.source, `g${pattern.flags}`),
)

/** The line with every secret replaced, so no hit copies one. */
export function maskSecrets(text: string): string {
  return MASKED.reduce((masked, pattern) => masked.replace(pattern, '[redacted]'), text)
}

/** A changed line as hit text: masked before it is cut, so a cut cannot leave half a secret. */
export function hitLine(text: string, limit: number): string {
  return maskSecrets(text).trim().slice(0, limit)
}

/** A line longer than this is not scanned, since a pattern could stall on it; it is flagged instead. */
export const MAX_LINE = 10_000

/** The hit for a line too long to scan. Its text is never copied, as a cut could leave half a secret. */
export function longLineHit(check: CheckName, file: DiffFile, line: DiffLine): Hit {
  const text = `${line.kind === 'add' ? '+' : '-'}[line of ${line.text.length} characters]`
  return { check, rule: 'unreadable line', file: file.path, line: line.line, text }
}
