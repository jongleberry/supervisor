const ESCAPES: Record<string, number> = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 }

/** Reads a git C-style quoted path (`"caf\303\251.ts"`), decoding octal bytes as UTF-8. */
export function unquotePath(text: string): string {
  if (!/^".*"$/s.test(text)) return text
  const bytes: number[] = []
  for (const m of text.slice(1, -1).matchAll(/\\([0-7]{1,3})|\\(.?)|([^\\]+)/gs)) {
    if (m[1] !== undefined) bytes.push(Number.parseInt(m[1], 8) & 0xff)
    else if (m[3] !== undefined) bytes.push(...Buffer.from(m[3]))
    else bytes.push(ESCAPES[m[2]!] ?? m[2]!.charCodeAt(0))
  }
  return Buffer.from(bytes).toString('utf8')
}

const QUOTED = String.raw`"(?:[^"\\]|\\.)*"`

/** The old and new paths of a `diff --git` header, quoted or not, or undefined when unreadable. */
export function parseDiffHeader(line: string): { before: string; after: string } | undefined {
  // An unquoted `a/P b/P` splits at its middle, so a path holding ` b/` is not cut short.
  const half = (line.length - 5) / 2
  if (Number.isInteger(half) && line.startsWith('a/') && line.slice(2 + half, 5 + half) === ' b/') {
    const path = line.slice(2, 2 + half)
    if (path === line.slice(5 + half) && !path.includes('"')) return { before: path, after: path }
  }
  const m =
    new RegExp(`^(${QUOTED}) (${QUOTED})$`).exec(line) ??
    new RegExp(`^(${QUOTED}) (b/.+)$`).exec(line) ??
    new RegExp(`^(a/.+?) (${QUOTED})$`).exec(line) ??
    /^(a\/.+?) (b\/.+)$/.exec(line)
  if (!m) return undefined
  const before = unquotePath(m[1]!)
  const after = unquotePath(m[2]!)
  if (!before.startsWith('a/') || !after.startsWith('b/')) return undefined
  return { before: before.slice(2), after: after.slice(2) }
}

/** The path on a `--- ` or `+++ ` line, or undefined for `/dev/null` and a line that is absent. */
export function markerPath(meta: readonly string[], marker: '--- ' | '+++ '): string | undefined {
  const text = meta.find((line) => line.startsWith(marker))?.slice(4)
  const path = text === undefined ? undefined : unquotePath(text.replace(/\t.*$/, ''))
  return path === undefined || path === '/dev/null' ? undefined : path.replace(/^[ab]\//, '')
}
