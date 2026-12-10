import type { DiffFile } from './types.js'

/** `name=$(mktemp ...)` or `` name=`mktemp ...` ``: a variable the script itself points at a new temp path. */
const MKTEMP = /^[A-Za-z_]\w*=["']?(?:\$\(|`)\s*mktemp\b/
const ASSIGN = /(?<![\w$-])([A-Za-z_]\w*)\+?=(?!=)/g
const RM = /\brm\s+([^;&|)`]*)/g
/** `trap '<commands>' SIGNAL...`: the commands run later, so their `rm` is read apart from the rest of the line. */
const TRAP = /(\btrap\s+')([^']*)('\s+[A-Z0-9]+(?:\s+[A-Z0-9]+)*\s*(?:#.*)?$)/

/**
 * Names the file's own text assigns from `mktemp`, including the context around each added line. A
 * name that is assigned anything else anywhere in that text no longer proves a temp path.
 */
export function tempVars(file: DiffFile): Set<string> {
  const sides = new Set<readonly string[]>()
  for (const line of file.lines) if (line.kind === 'add') sides.add(line.side)
  const made = new Set<string>()
  const other = new Set<string>()
  for (const side of sides) {
    for (const text of side) {
      for (const match of text.matchAll(ASSIGN)) {
        const name = match[1]!
        if (MKTEMP.test(text.slice(match.index))) made.add(name)
        else other.add(name)
      }
    }
  }
  return new Set([...made].filter((name) => !other.has(name)))
}

const TARGET = /^"?\$(?:\{(\w+)\}|(\w+))((?:\/[\w.-]+)*)"?$/

function isTempTarget(token: string, vars: ReadonlySet<string>): boolean {
  const match = TARGET.exec(token)
  if (!match || match[3]!.split('/').includes('..')) return false
  return vars.has(match[1] ?? match[2]!)
}

/** Whether every operand of one `rm` is a temp path; an operand that is not one, in any quoting, fails. */
function onlyTemp(rest: string, vars: ReadonlySet<string>): boolean {
  const all = rest.split(/\s+/).filter((token) => token !== '')
  const end = all.indexOf('--')
  // After `--` every word is an operand, even one that starts with a dash.
  const tokens = all.slice(0, end < 0 ? all.length : end).filter((t) => !t.startsWith('-'))
  if (end >= 0) tokens.push(...all.slice(end + 1))
  return tokens.length > 0 && tokens.every((token) => isTempTarget(token, vars))
}

const stripRm = (text: string, vars: ReadonlySet<string>): string =>
  text.replace(RM, (whole, rest: string) => (onlyTemp(rest, vars) ? '' : whole))

/**
 * The line without its `rm` commands whose every operand is a `mktemp` variable of this file (or a
 * plain path below one), so they cannot be what trips a delete rule. Any other `rm` stays.
 */
export function withoutTempRm(text: string, vars: ReadonlySet<string>): string {
  if (vars.size === 0) return text
  const body = text.replace(TRAP, (_whole, open: string, cmd: string, close: string) =>
    [open, stripRm(cmd, vars), close].join(''),
  )
  return stripRm(body, vars)
}
