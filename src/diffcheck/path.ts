const ESCAPES: Record<string, string> = {
  a: '\x07',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
}

/** A path as Git prints it: C-style quoted when it holds odd bytes, whose octal escapes are UTF-8. */
export function unquotePath(raw: string): string {
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return raw
  const bytes: number[] = []
  const body = raw.slice(1, -1)
  for (let at = 0; at < body.length; at += 1) {
    const octal = /^[0-7]{1,3}/.exec(body.slice(at + 1, at + 4))?.[0]
    if (body[at] !== '\\') bytes.push(...Buffer.from(body[at]!))
    else if (octal) {
      bytes.push(parseInt(octal, 8))
      at += octal.length
    } else {
      at += 1
      bytes.push(...Buffer.from(ESCAPES[body[at]!] ?? body[at] ?? ''))
    }
  }
  return Buffer.from(bytes).toString('utf8')
}
