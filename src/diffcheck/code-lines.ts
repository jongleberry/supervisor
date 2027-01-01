import type { SgNode } from '@ast-grep/napi'
import { all, argumentsOf, calleeOf, rowOf } from './code-settings.js'
import { perTree, type Tree } from './syntax.js'
import type { DiffLine } from './types.js'

const commentsOf = perTree(({ root }) => all(root, 'comment'))

/**
 * Whether a changed line sets a value: the value starts on it, or the line names the setting and the line of
 * the value did not change.
 */
export const setsOn = (line: DiffLine, value: SgNode, owner: number | undefined): boolean =>
  rowOf(value) === line.at || (owner === line.at && !line.changed.has(rowOf(value)))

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

/** What pairs a value set on a line: the line, or only that the value is below it when the line just names it. */
export const keyOn = (line: DiffLine, value: SgNode, key: string): string =>
  rowOf(value) === line.at ? key : 'below'

/** A line with its spacing, trailing comma before `)` and trailing `,` or `;` removed. */
export const normalize = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/,\s*\)/g, ')')
    .replace(/[,;]$/, '')

/** A test, suite or benchmark call, and its table. */
export const TITLED =
  /^(?:x|f)?(?:it|test|describe|suite|context|specify|bench)(?:\.\w+)*(?:[(`].*)?$/s

/** Whether a string is the title of a test: a name, not a command. */
function isTitle(node: SgNode): boolean {
  const call = node.parent()?.parent()
  return (
    call?.kind() === 'call_expression' &&
    TITLED.test(calleeOf(call)) &&
    argumentsOf(call)[0]?.id() === node.id()
  )
}

/** Text in a string as the program that reads it sees it: `{\"retries\": 3}` without the backslashes. */
export const unescaped = (text: string): string => text.replace(/\\(["'`])/g, '$1')

/** The text of strings and templates, apart from test titles, by the line it is on. */
const stringsByRow = perTree(({ root }) => {
  const texts = [...all(root, 'string'), ...all(root, 'template_string')]
    .filter((node) => !isTitle(node))
    .flatMap((node) =>
      node
        .text()
        .slice(1, -1)
        .split('\n')
        .map((text, i) => ({ text: unescaped(text), row: rowOf(node) + i })),
    )
  return Map.groupBy(texts, ({ row }) => row)
})

/** The text of the strings and templates on a line, apart from test titles. */
export const stringsIn = (tree: Tree, at: number): string[] =>
  (stringsByRow(tree).get(at) ?? []).map(({ text }) => text)
