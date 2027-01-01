import type { SgNode } from '@ast-grep/napi'
import { endRow, rowOf } from './code-settings.js'
import { isScript, leavesOf, parseAs } from './grammars.js'
import type { DiffFile, DiffLine } from './types.js'

/** Commands that set a variable named by a plain argument. */
const SETTERS = new Set(['read', 'readarray', 'mapfile', 'printf', 'getopts'])
/** Strings and heredocs: a shell may run their text, as it does for `trap` and `eval`. */
const QUOTED = new Set(['raw_string', 'string_content', 'heredoc_body'])
/** Operators of `${name:=value}` and `${name=value}`, which set the variable. */
const DEFAULTS = new Set([':=', '='])

const kindOf = (node: SgNode): string => String(node.kind())

const commandsIn = (root: SgNode): SgNode[] => root.findAll({ rule: { kind: 'command' } })

/** The words of a command: its name, then its arguments. Variables set for it are left out. */
function wordsOf(command: SgNode): SgNode[] {
  const children = command.children()
  return children.slice(children.findIndex((child) => kindOf(child) === 'command_name'))
}

/** Whether a value is the output of one `mktemp` command and nothing else. */
function isMktemp(value: SgNode): boolean {
  const parts = value.children().filter((part) => kindOf(part) !== '"')
  if (kindOf(value) === 'string') return parts.length === 1 && isMktemp(parts[0]!)
  return (
    kindOf(value) === 'command_substitution' &&
    parts.length === 3 &&
    kindOf(parts[1]!) === 'command' &&
    wordsOf(parts[1]!)[0]!.text() === 'mktemp'
  )
}

/** What a variable's name does where it stands: gets a `mktemp` path, gets something else, or is only read. */
function useOf(name: SgNode): 'temp' | 'other' | 'read' {
  const parent = name.parent()!
  const around = parent.children()
  switch (kindOf(parent)) {
    case 'simple_expansion':
    case 'declaration_command':
      return 'read'
    case 'expansion':
      return around.some((part) => DEFAULTS.has(kindOf(part))) ? 'other' : 'read'
    case 'variable_assignment':
      return around.length === 3 && kindOf(around[1]!) === '=' && isMktemp(around[2]!)
        ? 'temp'
        : 'other'
    default:
      return 'other'
  }
}

/** Shell text, and the text of its strings and heredocs, each as a tree. */
function treesIn(text: string): SgNode[] {
  const root = parseAs('bash', text)
  if (!root) return []
  const quoted = leavesOf(root).filter((leaf) => QUOTED.has(kindOf(leaf)))
  return [root, ...quoted.flatMap((leaf) => treesIn(bare(leaf)))]
}

/** The text of a string without the single quotes around it. */
const bare = (leaf: SgNode): string =>
  kindOf(leaf) === 'raw_string' ? leaf.text().slice(1, -1) : leaf.text()

/**
 * The text the parser skipped, without punctuation such as the `;;` of a `case` that opened above. What it
 * could still read inside an error is not in it.
 */
const skippedIn = (root: SgNode): SgNode[] =>
  root
    .findAll({ rule: { kind: 'ERROR' } })
    .flatMap((error) => (error.children().length === 0 ? [error] : error.children()))
    .filter((node) => node.children().length === 0 && kindOf(node) !== node.text())

/** The variables that hold a `mktemp` path and nothing else. `mains` are the trees not read from a string. */
function tempVars(trees: readonly SgNode[], mains: ReadonlySet<SgNode>): Set<string> {
  const temp = new Set<string>()
  const other = new Set<string>()
  for (const tree of trees) {
    for (const leaf of leavesOf(tree)) {
      if (kindOf(leaf) !== 'variable_name') continue
      const use = useOf(leaf)
      // An assignment in a string proves nothing, since the string may never run.
      if (use === 'temp' && mains.has(tree)) temp.add(leaf.text())
      else if (use === 'other') other.add(leaf.text())
    }
    for (const [name, ...args] of commandsIn(tree).map(wordsOf)) {
      if (SETTERS.has(name!.text())) for (const arg of args) other.add(arg.text())
    }
  }
  const skipped = trees.flatMap(skippedIn).map((node) => node.text())
  return new Set(
    [...temp].filter((name) => !other.has(name) && !skipped.some((text) => text.includes(name))),
  )
}

const PLAIN = /^(?:\/[\w.-]+)*\/?$/

/** Whether an operand is a temp variable, or a plain path below one. */
function isTemp(operand: SgNode, vars: ReadonlySet<string>): boolean {
  const names = operand.findAll({
    rule: { any: [{ kind: 'simple_expansion' }, { kind: 'expansion' }] },
  })
  const [name] = names
  if (names.length !== 1 || !name) return false
  const parts = name.children()
  if (parts.length !== (kindOf(name) === 'expansion' ? 3 : 2) || !vars.has(parts[1]!.text())) {
    return false
  }
  const leaves = leavesOf(operand).filter((leaf) => kindOf(leaf) !== '"')
  const path = leaves.slice(parts.length).map((leaf) => leaf.text())
  return (
    leaves[0]!.range().start.index === name.range().start.index &&
    PLAIN.test(path.join('')) &&
    !path.join('').split('/').includes('..')
  )
}

/** Whether a command is an `rm` whose every operand is a temp path. */
function isTempRm(command: SgNode, vars: ReadonlySet<string>): boolean {
  const [name, ...args] = wordsOf(command)
  if (name!.text() !== 'rm') return false
  const end = args.findIndex((arg) => arg.text() === '--')
  // After `--` every word is an operand, even one that starts with a dash.
  const before = args.slice(0, end < 0 ? args.length : end)
  const operands = [
    ...before.filter((arg) => !arg.text().startsWith('-')),
    ...(end < 0 ? [] : args.slice(end + 1)),
  ]
  return operands.length > 0 && operands.every((operand) => isTemp(operand, vars))
}

type Cut = readonly [row: number, from: number, to: number]

/** Where the temp `rm` commands that fit on one line are, in a tree that starts at `row` and `column`. */
function cutsIn(root: SgNode, vars: ReadonlySet<string>, row = 0, column = 0): Cut[] {
  const skipped = skippedIn(root)
  return commandsIn(root).flatMap((command): Cut[] => {
    const [name, handler] = wordsOf(command)
    const { start, end } = command.range()
    // Text skipped on the same line may be one more operand.
    if (skipped.some((node) => rowOf(node) <= end.line && endRow(node) >= start.line)) return []
    if (name!.text() === 'trap' && handler && kindOf(handler) === 'raw_string') {
      const at = handler.range().start
      if (at.line !== endRow(handler)) return []
      return cutsIn(parseAs('bash', bare(handler))!, vars, row + at.line, column + at.column + 1)
    }
    if (start.line !== end.line || !isTempRm(command, vars)) return []
    return [[row + start.line, column + start.column, column + end.column]]
  })
}

/**
 * The cuts of each hunk that adds a line. The variables are those of all these hunks together, since one
 * hunk can set a variable that an `rm` in another one deletes.
 */
function cutsOf(file: DiffFile): Map<readonly string[], Cut[]> {
  const added = file.lines.filter((line) => line.kind === 'add')
  const read = [...new Set(added.map((line) => line.side))].map(
    (side) => [side, treesIn(`${side.join('\n')}\n`)] as const,
  )
  const mains = new Set(read.flatMap(([, trees]) => trees.slice(0, 1)))
  const vars = tempVars(
    read.flatMap(([, trees]) => trees),
    mains,
  )
  return new Map(
    read.map(([side, trees]) => [side, trees.slice(0, 1).flatMap((main) => cutsIn(main, vars))]),
  )
}

/**
 * Reads an added line without its `rm` commands whose every operand is a `mktemp` variable of the file's
 * hunks (or a plain path below one), so they cannot be what trips a delete rule. Any other `rm` stays, as
 * does every `rm` in a file that is not a shell script.
 */
export function tempRmReader(file: DiffFile): (line: DiffLine) => string {
  if (!isScript(file.path)) return ({ text }) => text
  let cuts: ReturnType<typeof cutsOf> | undefined
  return ({ side, at, text }) => {
    cuts ??= cutsOf(file)
    return cuts
      .get(side)!
      .filter(([row]) => row === at)
      .reduceRight((rest, [, from, to]) => rest.slice(0, from) + rest.slice(to), text)
  }
}
