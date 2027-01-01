import type { SgNode } from '@ast-grep/napi'
import { rowOf } from './code-settings.js'
import { parseAs, type Language } from './grammars.js'
import { unreadIn } from './syntax.js'

/** The tests one side of a hunk declares, by the index of the line each opens on. */
export interface Declared {
  tests: ReadonlySet<number>
  /** `tests`, and the lines that open a test if the parser misread where a string or a comment starts. */
  maybe: ReadonlySet<number>
  /** The lines that start with an attribute or an annotation, which does not name the test it is on. */
  attributes: ReadonlySet<number>
}

type Span = readonly [open: string, close: string]

interface Reader {
  /** What opens and closes a string or a comment that can span lines: a hunk can start inside one. */
  spans: readonly Span[]
  /** Whether the tokens of a line declare a test. */
  isTest: (tokens: readonly string[]) => boolean
  /** The token an attribute or an annotation starts with. */
  mark?: string
}

/** The last name of a dotted path that starts at `from`: `test` in `tokio::test`. */
function lastName(tokens: readonly string[], from: number, separator: string): string | undefined {
  let at = from
  while (tokens[at + 1] === separator) at += 2
  return tokens[at]
}

const COMMENT = ['/*', '*/'] as const

const READERS: Record<Language, Reader> = {
  go: {
    spans: [['`', '`'], COMMENT],
    isTest: (tokens) =>
      tokens[0] === 'func' &&
      tokens.some(
        (token, i) =>
          /^Test\w*$/.test(token) && tokens[i + 1] === '(' && (i === 1 || tokens[i - 1] === ')'),
      ),
  },
  java: {
    spans: [['"""', '"""'], COMMENT],
    isTest: (tokens) =>
      tokens.some((token, i) => token === '@' && lastName(tokens, i + 1, '.') === 'Test'),
    mark: '@',
  },
  python: {
    spans: [
      ['"""', '"""'],
      ["'''", "'''"],
    ],
    isTest: (tokens) =>
      tokens.some((token, i) => /^test\w*$/.test(token) && tokens[i - 1] === 'def'),
  },
  rust: {
    spans: [['"', '"'], COMMENT],
    isTest: (tokens) =>
      tokens.some(
        (token, i) =>
          token === '#' && tokens[i + 1] === '[' && lastName(tokens, i + 2, '::') === 'test',
      ),
    mark: '#',
  },
}

/** The tokens of a tree in order. It keeps its own stack, since a long expression nests very deep. */
function leavesOf(root: SgNode): SgNode[] {
  const leaves: SgNode[] = []
  const stack = [root]
  for (let node = stack.pop(); node; node = stack.pop()) {
    const children = node.children()
    if (children.length === 0) leaves.push(node)
    for (const child of children.reverse()) stack.push(child)
  }
  return leaves
}

/**
 * The tokens of each line. In code the hunk cuts off the parser still splits tokens as the language does,
 * but builds other nodes from them: `def test_a():` can become a call.
 */
const tokensOf = (root: SgNode): [number, string[]][] =>
  [...Map.groupBy(leavesOf(root), rowOf)].map(([row, nodes]) => [
    row,
    nodes.map((node) => node.text()),
  ])

const rowsWhere = (
  lines: readonly [number, string[]][],
  test: (tokens: readonly string[]) => boolean,
): Set<number> => new Set(lines.filter(([, tokens]) => test(tokens)).map(([row]) => row))

const known = new WeakMap<readonly string[], { declared: Declared | undefined }>()

/** Whether the text can start inside the span: it closes there before another one opens. */
function canStartIn(text: string, [open, close]: Span): boolean {
  const [opens, closes] = [text.indexOf(open), text.indexOf(close)]
  return closes >= 0 && (opens < 0 || closes <= opens)
}

interface Reading {
  lines: [number, string[]][]
  tests: Set<number>
  /** Tests inside a string, when the text has an error that can pair the wrong quotes. */
  quoted: number[]
  /** Whether the parser read all of it. */
  whole: boolean
}

function readText(language: Language, text: string): Reading | undefined {
  const root = parseAs(language, text)
  if (!root) return undefined
  const lines = tokensOf(root)
  const tests = rowsWhere(lines, READERS[language].isTest)
  const whole = unreadIn(root).length === 0
  const quoted = whole ? [] : leavesOf(root).flatMap((leaf) => quotedIn(language, leaf, text))
  return { lines, tests, quoted, whole }
}

/** The lines of a string of several lines that declare a test when the string is read as code. */
function quotedIn(language: Language, leaf: SgNode, text: string): number[] {
  const inside = leaf.text()
  const spans = inside.trim().includes('\n') && inside.length < text.length
  if (!spans || String(leaf.kind()).includes('comment')) return []
  const { tests, quoted } = readText(language, inside)!
  return [...tests, ...quoted].map((row) => rowOf(leaf) + row)
}

/** A Rust raw string closes with as many hashes as it opens with: one span for each number in the text. */
const rawSpans = (text: string): Span[] =>
  [...new Set(text.match(/"#+/g))].map((close) => [`r${close.slice(1)}"`, close])

function read(language: Language, side: readonly string[]): Declared | undefined {
  const { spans, mark } = READERS[language]
  const text = `${side.join('\n')}\n`
  const plain = readText(language, text)
  if (!plain) return undefined
  const raw = language === 'rust' ? rawSpans(text) : []
  const starts = [...spans, ...raw].filter((span) => canStartIn(text, span))
  const readings = [plain, ...starts.map(([open]) => readText(language, open + text)!)]
  // The text never says where it starts. Most hunks start in code, so that reading wins when it has
  // no error, and on a tie. Without an error the others still count as `maybe`: a hunk can close one
  // string at its top and open another at its end.
  const { lines, tests } = plain.whole
    ? plain
    : readings.reduce((best, next) => (next.tests.size > best.tests.size ? next : best))
  return {
    tests,
    maybe: new Set([...plain.quoted, ...readings.flatMap((reading) => [...reading.tests])]),
    attributes: rowsWhere(lines, ([token]) => token === mark),
  }
}

/** The tests of one side of a hunk, or `undefined` when its grammar cannot be loaded here. */
export function declaredIn(language: Language, side: readonly string[]): Declared | undefined {
  const found = known.get(side) ?? { declared: read(language, side) }
  known.set(side, found)
  return found.declared
}
