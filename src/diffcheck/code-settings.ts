import type { SgNode } from '@ast-grep/napi'
import { perTree, type Tree } from './syntax.js'
import type { DiffLine } from './types.js'

/** A setting in source code: its name, the node of its value, and the call it is an option of. */
export interface Setting {
  name: string
  value: SgNode
  /** The callee when the setting is a key of an object passed straight to a call. */
  optionOf?: string
}

/** The nodes that give a name a value, and the fields that hold the two. */
const NAMED = [
  ['pair', 'key', 'value'],
  ['variable_declarator', 'name', 'value'],
  ['assignment_expression', 'left', 'right'],
  ['augmented_assignment_expression', 'left', 'right'],
  ['assignment_pattern', 'left', 'right'],
  ['object_assignment_pattern', 'left', 'right'],
  ['required_parameter', 'pattern', 'value'],
  ['public_field_definition', 'name', 'value'],
] as const

const SPY = /^(?:vi|vitest|jest)\.spyOn$/
const FUNCTION = /^(?:arrow_function|function_expression|generator_function)$/

const all = (root: SgNode, kind: string): SgNode[] => root.findAll({ rule: { kind } })

/** The callee of a call as written, without spacing and optional chaining. */
export const calleeOf = (call: SgNode): string =>
  call.field('function')!.text().replace(/\s+/g, '').replaceAll('?.', '.')

/** The arguments of a call, without comments. */
export const argumentsOf = (call: SgNode): SgNode[] =>
  call
    .field('arguments')!
    .children()
    .filter((node) => node.isNamed() && node.kind() !== 'comment')

export const callsIn = ({ root }: Tree): SgNode[] => all(root, 'call_expression')

function optionOf(pair: SgNode): string | undefined {
  const call = pair.parent()!.parent()!.parent()
  return pair.parent()!.parent()!.kind() === 'arguments' && call?.kind() === 'call_expression'
    ? calleeOf(call)
    : undefined
}

/** A function or a spy is not the value of a setting. */
const isSetting = (value: SgNode): boolean =>
  !FUNCTION.test(String(value.kind())) &&
  !(value.kind() === 'call_expression' && SPY.test(calleeOf(value)))

/** Every name that code gives a value and that matches `pattern`. A shorthand key is its own value. */
export function settingsIn({ root }: Tree, pattern: RegExp): Setting[] {
  const named = NAMED.flatMap(([kind, left, right]) =>
    all(root, kind).flatMap((node) => {
      const value = node.field(right)
      const target = node.field(left)!
      // `const { timeout } = options` names no value of its own.
      if (/^(?:object|array)_pattern$/.test(String(target.kind()))) return []
      const name = target
        .text()
        .replace(/^['"]|['"]$/g, '')
        .replace(/^.*\./s, '')
      if (!value || !pattern.test(name) || !isSetting(value)) return []
      return [{ name, value, ...(kind === 'pair' && { optionOf: optionOf(node) }) }]
    }),
  )
  const short = all(root, 'shorthand_property_identifier')
    .filter((node) => pattern.test(node.text()))
    .map((value) => ({ name: value.text(), value }))
  return [...named, ...short]
}

/** The number a node computes, or `null` when it is not plain arithmetic on numbers. */
export function numberIn(node: SgNode): number | null {
  switch (node.kind()) {
    case 'number':
      return Number(node.text().replaceAll('_', ''))
    case 'string': {
      const text = node.text().slice(1, -1).trim()
      return /^\d[\d_]*(?:\.\d+)?$/.test(text) ? Number(text.replaceAll('_', '')) : null
    }
    case 'parenthesized_expression':
      return numberIn(node.child(1)!)
    case 'binary_expression': {
      const [left, right] = [numberIn(node.field('left')!), numberIn(node.field('right')!)]
      if (left === null || right === null) return null
      switch (node.field('operator')!.text()) {
        case '*':
          return left * right
        case '/':
          return left / right
        case '+':
          return left + right
        case '-':
          return left - right
        default:
          return null
      }
    }
    default:
      return null
  }
}

const commentsOf = perTree(({ root }) => all(root, 'comment'))

/** The index of the line a node starts on, in its side of the hunk. */
export const rowOf = (node: SgNode): number => node.range().start.line

/** Whether the parser could not tell what surrounds a node. */
export const isLoose = (node: SgNode): boolean =>
  node.ancestors().some((parent) => parent.kind() === 'ERROR')

/** Whether any text on the line was unread. */
export const isUnreadLine = ({ unread }: Tree, at: number): boolean =>
  unread.some((node) => node.range().start.line <= at && at <= node.range().end.line)

/** Whether text before the line was unread, so the line may not be what it looks like. */
export const isAfterUnread = ({ unread }: Tree, at: number): boolean =>
  unread.some((node) => rowOf(node) < at)

/**
 * A line as a pairing key: its comments removed and each value blanked, so a lowered setting in one place
 * never proves a raised one in another.
 */
export function lineKey(tree: Tree, line: DiffLine, values: readonly SgNode[]): string {
  const start = tree.starts[line.at]!
  const cuts = [
    ...commentsOf(tree).map((node) => ({ node, by: '' })),
    ...values.map((node) => ({ node, by: '#' })),
  ]
    .map(({ node, by }) => ({
      from: Math.max(0, node.range().start.index - start),
      to: Math.min(line.text.length, node.range().end.index - start),
      by,
    }))
    .filter(({ from, to }) => from < to)
    // A value inside another value goes with it.
    .filter(
      (cut, _, every) => !every.some((o) => o !== cut && o.from <= cut.from && o.to >= cut.to),
    )
    .sort((a, b) => b.from - a.from)
  let text = line.text
  for (const { from, to, by } of cuts) text = text.slice(0, from) + by + text.slice(to)
  return normalize(text)
}

/** A line with its spacing, trailing comma before `)` and trailing `,` or `;` removed. */
export const normalize = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/,\s*\)/g, ')')
    .replace(/[,;]$/, '')

/** The strings and templates of a tree, by the line each starts on. */
const stringsByRow = perTree(({ root }) =>
  Map.groupBy([...all(root, 'string'), ...all(root, 'template_string')], rowOf),
)

/** The strings and templates that start on a line, as text. */
export const stringsIn = (tree: Tree, at: number): string[] =>
  (stringsByRow(tree).get(at) ?? []).map((node) => node.text().slice(1, -1))
