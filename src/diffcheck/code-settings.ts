import type { SgNode } from '@ast-grep/napi'
import type { Tree } from './syntax.js'

/** A setting in source code: its name, the node of its value, and the call it is an option of. */
export interface Setting {
  name: string
  value: SgNode
  /** The index of the line its name is on. */
  owner: number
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

export const all = (root: SgNode, kind: string): SgNode[] => root.findAll({ rule: { kind } })

/** A name or member chain as written, without spacing and optional chaining. */
export const nameOf = (node: SgNode): string =>
  node.text().replace(/\s+/g, '').replaceAll('?.', '.')

/** The callee of a call, as `nameOf` gives it. */
export const calleeOf = (call: SgNode): string => nameOf(call.field('function')!)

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

/** The settings in JSX attributes: `<Poller timeout={1000} />`. An attribute has no fields to read. */
const attributesIn = ({ root, jsx }: Tree): Setting[] =>
  (jsx ? all(root, 'jsx_attribute') : []).flatMap((node) => {
    const [name, , given] = node.children()
    const value =
      given?.kind() === 'jsx_expression'
        ? given.children().find((child) => child.isNamed() && child.kind() !== 'comment')
        : given
    return value ? [{ name: name!.text(), value, owner: endRow(name!) }] : []
  })

/** Every name that code gives a value and that matches `pattern`. A shorthand key is its own value. */
export function settingsIn(tree: Tree, pattern: RegExp): Setting[] {
  const { root } = tree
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
      return [
        {
          name,
          value,
          owner: endRow(target),
          ...(kind === 'pair' && { optionOf: optionOf(node) }),
        },
      ]
    }),
  )
  const short = all(root, 'shorthand_property_identifier')
    .filter((node) => pattern.test(node.text()))
    .map((value) => ({ name: value.text(), value, owner: rowOf(value) }))
  const attributes = attributesIn(tree).filter(
    ({ name, value }) => pattern.test(name) && isSetting(value),
  )
  return [...named, ...short, ...attributes]
}

/** Whether `+` joins the node as text. */
const isText = (node: SgNode): boolean =>
  node.kind() === 'string' || (node.kind() === 'parenthesized_expression' && isText(node.child(1)!))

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
      const operator = node.field('operator')!.text()
      if (operator === '+' && [node.field('left')!, node.field('right')!].some(isText)) return null
      switch (operator) {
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

/** The index of the line a node starts on, in its side of the hunk. */
export const rowOf = (node: SgNode): number => node.range().start.line

/** The index of the line a node ends on, in its side of the hunk. */
export const endRow = (node: SgNode): number => node.range().end.line

/** The index of the line that names what a call calls. */
export const calleeRow = (call: SgNode): number => endRow(call.field('function')!)

/** Whether the parser could not tell what surrounds a node. */
export const isLoose = (node: SgNode): boolean =>
  node.ancestors().some((parent) => parent.kind() === 'ERROR')

/** Whether any text on the line was unread. */
export const isUnreadLine = ({ unread }: Tree, at: number): boolean =>
  unread.some((node) => node.range().start.line <= at && at <= node.range().end.line)

/** Whether text before the line was unread, so the line may not be what it looks like. */
export const isAfterUnread = ({ unread }: Tree, at: number): boolean =>
  unread.some((node) => rowOf(node) < at)
