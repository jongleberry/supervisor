import type { SgNode } from '@ast-grep/napi'
import { argumentsOf, calleeOf, callsIn, rowOf } from './code-settings.js'
import { isCode, perTree, treeOf, type Tree } from './syntax.js'
import type { DiffFile, DiffLine } from './types.js'

/** A changed line that opens a test or a suite. */
export interface Opener {
  line: DiffLine
  /** What pairs it with an opener of the same file. */
  key: string
  /** What identifies the test in any file, or `undefined` when it cannot be read. */
  title?: string
}

const NAMES = '(?:x|f)?(?:it|test|describe|suite|context|specify)'
const MODIFIERS =
  '(?:only|skip|skipIf|runIf|each|todo|fails|failing|fixme|concurrent|sequential|serial|parallel|describe)'
const TEST = new RegExp(`^${NAMES}(?:\\.${MODIFIERS})*$`)
/** A call-style test in a language ast-grep does not read here, such as PHP or Dart. */
const CALL = new RegExp(`^\\s*${NAMES}(?:\\.${MODIFIERS})*\\s*[(\`]`)
/** A line that may open a test in a hunk with unread text. */
const MAYBE = new RegExp(`^\\s*${NAMES}\\s*[.(\`]`)

/** A named test function in Python or Go, or a test attribute in Rust, Java or .NET. */
const NAMED =
  /^\s*(?:(?:async\s+)?def\s+test\w*\s*\(|func\s+(?:\([^)]*\)\s*)?Test\w*\s*\(|#\[(?:\w+::)?test\b|@Test\b|\[(?:Fact|Theory|Test|TestCase)\b)/
const isOpener = (text: string): boolean => NAMED.test(text) || CALL.test(text)
const ATTRIBUTE = /^\s*(?:#\[|@|\[)/

/** A line that opens a call, joined with the next one when a formatter wrapped the title onto it. */
const callText = ({ text, side, at }: DiffLine): string =>
  (/\(\s*$/.test(text) ? text.trimEnd() + (side[at + 1] ?? '').trim() : text).trim()

/** Whether a call begins its line: `const ctx = context()` opens no test. */
const beginsLine = ({ root, starts }: Tree, call: SgNode): boolean => {
  // The root starts at its first token, so its text leaves out the spaces before it.
  const { index } = root.range().start
  const from = Math.max(starts[rowOf(call)]! - index, 0)
  return /^\s*(?:await\s+)?$/.test(root.text().slice(from, call.range().start.index - index))
}

/** The test calls of a tree by the line each begins: what is called, and its title. */
const testsIn = perTree((tree: Tree) => {
  const found = new Map<number, { key: string; title?: string }>()
  for (const call of callsIn(tree)) {
    // The title of `it.each(rows)('title', fn)` belongs to the outer call, never to the table.
    const inner = call.field('function')!
    const named = inner.kind() === 'call_expression' ? inner : call
    const isTable = named === call && call.parent()?.kind() === 'call_expression'
    if (isTable || !TEST.test(calleeOf(named)) || !beginsLine(tree, call)) continue
    const first =
      named === call && calleeOf(call).endsWith('.each') ? undefined : argumentsOf(call)[0]
    const text = first?.text() ?? ''
    const readable = first?.kind() === 'string' || first?.kind() === 'template_string'
    found.set(rowOf(call), {
      key: readable ? text.slice(1, -1) : `${calleeOf(call)}(${text}`,
      ...(readable && { title: text.slice(1, -1) }),
    })
  }
  return found
})

function codeOpener(path: string, line: DiffLine): Opener[] {
  const tree = treeOf(path, line.side)
  const found = testsIn(tree).get(line.at)
  if (found) return [{ line, ...found }]
  // Unread text can hide a test: an opener without a title is asked about, not dropped.
  return tree.unread.length > 0 && MAYBE.test(line.text) ? [{ line, key: callText(line) }] : []
}

/**
 * A bare attribute (`#[test]`, `@Test`, `[Fact]`) names nothing, and two files may each hold a test
 * with the same declaration, so it is identified by the whole test: the changed lines of its own kind
 * after it, up to the next opener. Only the same body in another file proves a move.
 */
function bodyOf(file: DiffFile, line: DiffLine): string | undefined {
  const body: string[] = []
  for (const next of file.lines.slice(file.lines.indexOf(line) + 1)) {
    if (next.kind !== line.kind || next.block !== line.block || isOpener(next.text)) break
    body.push(next.text.trim())
  }
  return body.some((text) => !ATTRIBUTE.test(text) && text) ? body.join('\n') : undefined
}

function textOpener(file: DiffFile, line: DiffLine): Opener[] {
  if (CALL.test(line.text)) return [{ line, key: callText(line), title: callText(line) }]
  if (!NAMED.test(line.text)) return []
  const key = line.text.trim()
  const title = ATTRIBUTE.test(key) ? bodyOf(file, line) : key
  return [{ line, key, ...(title !== undefined && { title }) }]
}

/** The changed lines of a file that open a test or a suite. */
export const openersOf = (file: DiffFile): Opener[] =>
  file.lines.flatMap((line) =>
    isCode(file.path) ? codeOpener(file.path, line) : textOpener(file, line),
  )
