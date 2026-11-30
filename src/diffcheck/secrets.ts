import type { CheckName, DiffFile, DiffLine, Hit } from './types.js'

/** Every pattern that marks a secret on a line; the rules and the masking share them. */
export const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/
export const SECRET_TOKEN =
  /\b(gh[pousr]_[A-Za-z0-9]{36,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_\w{16,})/
/** No leading boundary, so `GITHUB_TOKEN` and `apiToken` match; the bounded suffix keeps the scan linear. */
export const SECRET_LITERAL =
  /(secret|password|passwd|api[_-]?key|token)\w{0,64}['"]?\s*[:=]\s*['"][^'"\s]{12,}['"]/i

/**
 * An unquoted `NAME_PASSWORD=value` assignment in a shell line or `.env` file. The keyword is the whole
 * name or follows `_` after at most 64 upper-case characters, so `MONKEY` is not a hit. The value is 8
 * or more characters that do not start with `$` (a reference), a quote (SECRET_LITERAL's) or `=` (a
 * comparison), and runs to the end of the shell word, quotes included; the scan stays linear.
 */
export const SECRET_ASSIGN = /\b(?:[A-Z0-9_]{0,64}_)?(?:PASSWORD|SECRET|TOKEN|KEY)=[^\s$'"`=]\S{7,}/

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
