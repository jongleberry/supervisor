import type { SgNode } from '@ast-grep/napi'
import { rowOf } from './code-settings.js'
import { leavesOf, parseAs, type Grammar } from './grammars.js'
import { unreadIn } from './syntax.js'

/** What opens and closes a string or a comment that can span lines: a hunk can start inside one. */
export type Span = readonly [open: string, close: string]

const COMMENT = ['/*', '*/'] as const

const SPANS: Record<Grammar, readonly Span[]> = {
  // A glob such as `**/*.ts` looks like the end of a comment.
  json: [],
  toml: [
    ['"""', '"""'],
    ["'''", "'''"],
  ],
  go: [['`', '`'], COMMENT],
  java: [['"""', '"""'], COMMENT],
  python: [
    ['"""', '"""'],
    ["'''", "'''"],
  ],
  rust: [['"', '"'], COMMENT],
}

/** Whether the text can start inside the span: it closes there before another one opens. */
function canStartIn(text: string, [open, close]: Span): boolean {
  const [opens, closes] = [text.indexOf(open), text.indexOf(close)]
  return closes >= 0 && (opens < 0 || closes <= opens)
}

/** A Rust raw string closes with as many hashes as it opens with: one span for each number in the text. */
const rawSpans = (text: string): Span[] =>
  [...new Set(text.match(/"#+/g))].map((close) => [`r${close.slice(1)}"`, close])

/** What can open a string or a comment above the hunk that the text is inside of when it starts. */
const opensAbove = (language: Grammar, text: string): string[] =>
  [...SPANS[language], ...(language === 'rust' ? rawSpans(text) : [])]
    .filter((span) => canStartIn(text, span))
    // TOML has strings only as values.
    .map(([open]) => (language === 'toml' ? `x = ${open}` : open))

/** A token of a hunk. A string is one token, with its quotes. */
export interface Token {
  text: string
  row: number
  isString: boolean
}

/** One way to read a side of a hunk. Comments are left out. */
export interface Reading {
  tokens: Token[]
  /** The lines with text the parser made no token of. */
  unread: ReadonlySet<number>
  /** Whether the parser read all of it without an error. */
  whole: boolean
  /** Whether it comes from a string in another reading: the code in an f-string, or text an error can have quoted. */
  quoted: boolean
}

/** The ways to read a text, the likeliest first. */
export type Readings = [Reading, ...Reading[]]

/** In a cut-off TOML array, a string is read as a quoted key. */
const STRING = /^(?:string|quoted_key|\w*string_literal|char(?:acter)?_literal|rune_literal)$/

const isString = (node: SgNode): boolean => STRING.test(String(node.kind()))
const isComment = (node: SgNode): boolean => String(node.kind()).includes('comment')

/** The lines with text that is in no token, or in one the parser only calls an error. */
function unreadRows(text: string, leaves: readonly SgNode[]): number[] {
  const rows: number[] = []
  const add = (row: number, lines: string) =>
    lines.split('\n').forEach((line, i) => line.trim() !== '' && rows.push(row + i))
  let [end, row] = [0, 0]
  for (const leaf of leaves) {
    const { start, end: after } = leaf.range()
    add(row, text.slice(end, start.index))
    if (leaf.kind() === 'ERROR') add(start.line, leaf.text())
    ;[end, row] = [after.index, after.line]
  }
  add(row, text.slice(end))
  return rows
}

/**
 * Whether the parser read all of it. `unreadIn` on the whole tree reads the text of every node for the ones
 * with none, which takes too long in code that nests deep, so only the leaves are asked for theirs.
 */
const isWhole = (root: SgNode, leaves: readonly SgNode[]): boolean =>
  root.find({ rule: { kind: 'ERROR' } }) === null &&
  leaves.every((leaf) => (isString(leaf) ? unreadIn(leaf).length === 0 : leaf.text() !== ''))

/** The text as tokens, then each string of several lines when an error can have paired the wrong quotes. */
function read(language: Grammar, text: string, from = 0, quoted = false): Readings | undefined {
  const root = parseAs(language, text)
  if (!root) return undefined
  const leaves = leavesOf(root, (node) => isString(node) || isComment(node))
  const tokensOf = (nodes: readonly SgNode[]): Token[] =>
    nodes
      .filter((node) => !isComment(node) && node.text().trim() !== '')
      .map((node) => ({ text: node.text(), row: rowOf(node) + from, isString: isString(node) }))
  const tokens = tokensOf(leaves)
  // The code in an f-string: `f"{pytest.skip('slow')}"`.
  const inside = leaves
    .filter(isString)
    .flatMap((node) => node.children().filter((child) => child.kind() === 'interpolation'))
    .flatMap((node) => tokensOf(leavesOf(node, isString)))
  const unread = new Set(unreadRows(text, leaves).map((row) => row + from))
  const whole = isWhole(root, leaves)
  const mispaired = whole ? [] : tokens.filter(spansLines)
  return [
    { tokens, unread, whole, quoted },
    ...(inside.length > 0 ? [{ tokens: inside, unread, whole, quoted: true }] : []),
    ...mispaired.flatMap(({ text, row }) => read(language, withoutQuotes(text), row, true)!),
  ]
}

const spansLines = ({ isString, text }: Token): boolean => isString && text.includes('\n')

/** The text of a string between its quotes. */
export const withoutQuotes = (text: string): string =>
  text.replace(/^\w*#*(?:"""|'''|["'`])/, '').replace(/(?:"""|'''|["'`])#*$/, '')

const known = new WeakMap<readonly string[], { readings: Readings | undefined }>()

/**
 * The ways to read one side of a hunk as tokens, the likeliest first: as code from its first line, then as
 * text that starts inside a string or a comment. Tokens are right even where a cut-off hunk gives the wrong
 * nodes. `undefined` when the grammar cannot be loaded here.
 */
export function readingsOf(language: Grammar, side: readonly string[]): Readings | undefined {
  const found = known.get(side) ?? { readings: readSide(language, side) }
  known.set(side, found)
  return found.readings
}

function readSide(language: Grammar, side: readonly string[]): Readings | undefined {
  const text = `${side.join('\n')}\n`
  const plain = read(language, text)
  return (
    plain && [
      ...plain,
      ...opensAbove(language, text).flatMap((open) => read(language, open + text)!),
    ]
  )
}
