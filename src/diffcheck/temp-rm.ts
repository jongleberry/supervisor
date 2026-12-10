import type { DiffFile } from './types.js'

/** `name=$(mktemp ...)` or `` name=`mktemp ...` ``: a variable the script itself points at a new temp path. */
const MKTEMP = /\b([A-Za-z_]\w*)=["']?(?:\$\(|`)\s*mktemp\b/g
const RM = /\brm\s+([^;&|)`]*)/g

/** Names the file's own text assigns from `mktemp`, including the context around each added line. */
export function tempVars(file: DiffFile): Set<string> {
  const sides = new Set<readonly string[]>()
  for (const line of file.lines) if (line.kind === 'add') sides.add(line.side)
  const names = new Set<string>()
  for (const side of sides) {
    for (const text of side) {
      for (const match of text.matchAll(MKTEMP)) names.add(match[1]!)
    }
  }
  return names
}

const TARGET = /^"?\$(?:\{(\w+)\}|(\w+))((?:\/[\w.-]+)*)"?$/

function isTempTarget(token: string, vars: ReadonlySet<string>): boolean {
  const match = TARGET.exec(token)
  if (!match || match[3]!.split('/').includes('..')) return false
  return vars.has(match[1] ?? match[2]!)
}

/**
 * Whether every target of one `rm` is a temp path. A target that ends in a single quote closes a
 * `trap 'rm ...'` string: it must itself be a temp path, and what follows it is the trap's own text.
 */
function onlyTemp(rest: string, vars: ReadonlySet<string>): boolean {
  const tokens = rest.split(/\s+/).filter((token) => token !== '' && !token.startsWith('-'))
  if (tokens.length === 0) return false
  for (const token of tokens) {
    if (isTempTarget(token, vars)) continue
    return token.endsWith("'") && isTempTarget(token.slice(0, -1), vars)
  }
  return true
}

/**
 * The line without its `rm` commands whose every target is a `mktemp` variable of this file (or a
 * plain path below one), so they cannot be what trips a delete rule. Any other `rm` stays.
 */
export function withoutTempRm(text: string, vars: ReadonlySet<string>): string {
  if (vars.size === 0) return text
  return text.replace(RM, (whole, rest: string) => (onlyTemp(rest, vars) ? '' : whole))
}
