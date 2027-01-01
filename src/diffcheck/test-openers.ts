import type { SgNode } from '@ast-grep/napi'
import { argumentsOf, calleeOf, callsIn, rowOf } from './code-settings.js'
import { declaredIn } from './declared-tests.js'
import { languageOf, type Language } from './grammars.js'
import { isCode, perTree, treeOf, type Tree } from './syntax.js'
import type { DiffFile, DiffLine } from './types.js'

/** A changed line that opens a test or a suite. */
export interface Opener {
  line: DiffLine
  /** What pairs it with an opener of the same file. */
  key: string
  /** What identifies the test in any file, or `undefined` when it cannot be read. */
  title?: string
  /** The last old line of a removed block that could not be read, and may hold any number of tests. */
  until?: number
}

const NAMES = '(?:x|f)?(?:it|test|describe|suite|context|specify)'
const MODIFIERS =
  '(?:only|skip|skipIf|runIf|each|todo|fails|failing|fixme|concurrent|sequential|serial|parallel|describe)'
const TEST = new RegExp(`^${NAMES}(?:\\.${MODIFIERS})*$`)
/** A call-style test in a language ast-grep does not read here, such as PHP or Dart. */
const CALL = new RegExp(`^\\s*${NAMES}(?:\\.${MODIFIERS})*\\s*[(\`]`)
/** A line that may open a test in a hunk with unread text. */
const MAYBE = new RegExp(`^\\s*${NAMES}\\s*[.(\`]`)

/** A named test function in a language with no grammar here, such as Ruby, Scala or Groovy. */
const NAMED = /^\s*def\s+test\w*\s*\(/
/** A test attribute in such a language, for example Kotlin or C#. */
const MARKED = /^\s*(?:@Test\b|\[(?:Fact|Theory|Test|TestCase)\b)/
const ATTRIBUTE = /^\s*(?:@|\[)/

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
function bodyOf(
  file: DiffFile,
  line: DiffLine,
  opens: (line: DiffLine) => boolean,
  isAttribute: (line: DiffLine) => boolean,
): string | undefined {
  const body: DiffLine[] = []
  for (const next of file.lines.slice(file.lines.indexOf(line) + 1)) {
    if (next.kind !== line.kind || next.block !== line.block || opens(next)) break
    body.push(next)
  }
  return body.some((next) => !isAttribute(next) && next.text.trim())
    ? body.map(({ text }) => text.trim()).join('\n')
    : undefined
}

const titled = (line: DiffLine, title: string | undefined): Opener[] => [
  { line, key: line.text.trim(), ...(title !== undefined && { title }) },
]

function textOpener(file: DiffFile, line: DiffLine): Opener[] {
  if (CALL.test(line.text)) return [{ line, key: callText(line), title: callText(line) }]
  if (NAMED.test(line.text)) return titled(line, line.text.trim())
  if (!MARKED.test(line.text)) return []
  const opens = ({ text }: DiffLine) => [NAMED, MARKED, CALL].some((opener) => opener.test(text))
  return titled(
    line,
    bodyOf(file, line, opens, ({ text }) => ATTRIBUTE.test(text)),
  )
}

/** The removed lines of each block of a file. */
type RemovedBlocks = ReadonlyMap<number, DiffLine[]>

/** One opener for all the removed lines of a block, at the first of them. */
function unreadOpener(removed: RemovedBlocks, line: DiffLine): Opener[] {
  const block = removed.get(line.block)
  return block?.[0] === line ? [{ line, key: '', until: block.at(-1)!.line }] : []
}

/** A line that declares a test in a language read with a grammar. */
function declaredOpener(
  language: Language,
  file: DiffFile,
  removed: RemovedBlocks,
  line: DiffLine,
): Opener[] {
  const declared = declaredIn(language, line.side)
  // With no parser on this platform any removed line may be a test, so each removal is asked about.
  if (!declared) return unreadOpener(removed, line)
  const { tests, maybe, attributes } = declared
  // A hunk that starts inside a string can hide a test: a removal is asked about, not dropped.
  if (!tests.has(line.at)) {
    return line.kind === 'remove' && maybe.has(line.at) ? titled(line, undefined) : []
  }
  if (!attributes.has(line.at)) return titled(line, line.text.trim())
  return titled(
    line,
    bodyOf(
      file,
      line,
      ({ at }) => tests.has(at),
      ({ at }) => attributes.has(at),
    ),
  )
}

/** The changed lines of a file that open a test or a suite. */
export function openersOf(file: DiffFile): Opener[] {
  const language = languageOf(file.path)
  const removed = Map.groupBy(
    file.lines.filter(({ kind }) => kind === 'remove'),
    ({ block }) => block,
  )
  return file.lines.flatMap((line) => {
    if (isCode(file.path)) return codeOpener(file.path, line)
    return language ? declaredOpener(language, file, removed, line) : textOpener(file, line)
  })
}
