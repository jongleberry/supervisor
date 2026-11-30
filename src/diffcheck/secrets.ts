/** Every pattern that marks a secret on a line; the rules and the masking share them. */
export const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/
export const SECRET_TOKEN =
  /\b(gh[pousr]_[A-Za-z0-9]{36,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_\w{16,})/
export const SECRET_LITERAL =
  /\b(secret|password|passwd|api[_-]?key|token)\w*['"]?\s*[:=]\s*['"][^'"\s]{12,}['"]/i

const MASKED = [PRIVATE_KEY, SECRET_TOKEN, SECRET_LITERAL].map(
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
