import type { SgNode } from '@ast-grep/napi'
import { leavesOf, parseShell } from './grammars.js'

/** Strings and heredocs: a shell may run their text, as it does for `trap` and `eval`. */
const QUOTED = new Set(['raw_string', 'string_content', 'heredoc_body'])

export const kindOf = (node: SgNode): string => String(node.kind())

/** The index of the line a node starts on, in the text it was parsed from. */
export const rowOf = (node: SgNode): number => node.range().start.line

/** The index of the line a node ends on, in the text it was parsed from. */
export const endRow = (node: SgNode): number => node.range().end.line

export const commandsIn = (root: SgNode): SgNode[] => root.findAll({ rule: { kind: 'command' } })

/** The words of a command: its name, then its arguments. Variables set for it are left out. */
export function wordsOf(command: SgNode): SgNode[] {
  const children = command.children()
  return children.slice(children.findIndex((child) => kindOf(child) === 'command_name'))
}

/** A word as the shell sees it once quotes and backslashes are gone. */
export const plain = (word: SgNode): string => word.text().replace(/["'\\]/g, '')

/** What an `eval` runs, which the parser reads as plain words. */
function evaluated(command: SgNode): string[] {
  const words = wordsOf(command).map(plain)
  const at = words.indexOf('eval')
  return at < 0 ? [] : [words.slice(at + 1).join(' ')]
}

/** Shell text, and the text of its strings, its heredocs and what it passes to `eval`, each as a tree. */
export function treesIn(text: string): SgNode[] {
  const root = parseShell(text)
  if (!root) return []
  const quoted = leavesOf(root).filter((leaf) => QUOTED.has(kindOf(leaf)))
  const inner = [...quoted.map(bare), ...commandsIn(root).flatMap(evaluated)]
  return [root, ...inner.flatMap(treesIn)]
}

/** The text of a string without the single quotes around it. */
export const bare = (leaf: SgNode): string =>
  kindOf(leaf) === 'raw_string' ? leaf.text().slice(1, -1) : leaf.text()

/**
 * The text the parser skipped, without punctuation such as the `;;` of a `case` that opened above. What it
 * could still read inside an error is not in it.
 */
export const skippedIn = (root: SgNode): SgNode[] =>
  root
    .findAll({ rule: { kind: 'ERROR' } })
    .flatMap((error) => (error.children().length === 0 ? [error] : error.children()))
    .filter((node) => node.children().length === 0 && kindOf(node) !== node.text())
