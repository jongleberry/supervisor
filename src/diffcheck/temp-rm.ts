import type { DiffFile } from './types.js'

/** `name=$(mktemp ...)` or `` name=`mktemp ...` ``: a variable the script itself points at a new temp path. */
const MKTEMP = /\b([A-Za-z_]\w*)=["']?(?:\$\(|`)\s*mktemp\b/g
const RM = /\brm\s+([^;&|)'`]*)/g

/** Names the file's own text assigns from `mktemp`, including the context around each added line. */
export function tempVars(file: DiffFile): Set<string> {
  const texts = file.lines.flatMap((line) => (line.kind === 'add' ? [line.text, ...line.side] : []))
  return new Set(texts.flatMap((text) => [...text.matchAll(MKTEMP)].map((match) => match[1]!)))
}

function isTempTarget(token: string, vars: ReadonlySet<string>): boolean {
  const match = /^"?\$(?:\{(\w+)\}|(\w+))((?:\/[\w.-]+)*)"?$/.exec(token)
  if (!match || match[3]!.split('/').includes('..')) return false
  return vars.has(match[1] ?? match[2]!)
}

/**
 * The line without its `rm` commands whose every target is a `mktemp` variable of this file (or a
 * plain path below one), so they cannot be what trips a delete rule. Any other `rm` stays.
 */
export function withoutTempRm(text: string, vars: ReadonlySet<string>): string {
  if (vars.size === 0) return text
  return text.replace(RM, (whole, rest: string) => {
    const targets = rest.split(/\s+/).filter((token) => token !== '' && !token.startsWith('-'))
    return targets.length > 0 && targets.every((token) => isTempTarget(token, vars)) ? '' : whole
  })
}
