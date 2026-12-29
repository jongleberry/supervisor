import { hitLine, maskSecrets } from './secrets.js'

import { removalPatch, type DiffFile, type DiffLine, type Hit } from './types.js'

const MODIFIER =
  '(?:\\.(?:only|skip|skipIf|runIf|each|todo|fails|failing|fixme|concurrent|sequential|serial|parallel|describe))*'
/** A line that opens a test or a suite in JavaScript, Python, Go, Rust, Java or .NET. */
const OPENER = new RegExp(
  String.raw`^\s*(?:(?:x|f)?(?:it|test|describe|suite|context|specify)${MODIFIER}\s*[(\x60]` +
    String.raw`|(?:async\s+)?def\s+test\w*\s*\(|func\s+(?:\([^)]*\)\s*)?Test\w*\s*\(` +
    String.raw`|#\[(?:\w+::)?test\b|@Test\b|\[(?:Fact|Theory|Test|TestCase)\b)`,
)

/** An opener up to the end of its title, so a changed timeout or callback is not a removed test. */
const TITLED = /^[^'"`]*(['"`])(?:\\.|(?!\1).)*\1/

/** An opener's text, joined with the next line when a formatter wrapped the title onto it. */
function openerText({ text, side, at }: DiffLine): string {
  const next = side[at + 1]?.trim() ?? ''
  return /\(\s*$/.test(text) && /^['"`]/.test(next) ? text.trimEnd() + next : text
}

function keyOf(line: DiffLine): string {
  const text = openerText(line)
  return (TITLED.exec(text)?.[0] ?? text).trim()
}

const ATTRIBUTE = /^\s*(?:#\[|@|\[)/

/**
 * A bare attribute (`#[test]`, `@Test`, `[Fact]`) names nothing, and two files may each hold a test
 * with the same declaration, so it is keyed by the whole test: the changed lines of its own kind
 * after it, up to the next opener. Only the same body in another file proves a move.
 */
function bodyKey(file: DiffFile, line: DiffLine): string | undefined {
  const rest = file.lines.slice(file.lines.indexOf(line) + 1)
  const body: string[] = []
  for (const next of rest) {
    if (next.kind !== line.kind || next.block !== line.block || OPENER.test(next.text)) break
    body.push(next.text.trim())
  }
  return body.some((text) => !ATTRIBUTE.test(text) && text) ? body.join('\n') : undefined
}

/**
 * What identifies a test wherever it moves: its title text whatever the quotes, or the whole line for a
 * named function.
 */
function crossKey(file: DiffFile, line: DiffLine): string | undefined {
  const text = openerText(line)
  if (ATTRIBUTE.test(text)) return bodyKey(file, line)
  const each = /\.each\s*(\(|`)/.exec(text)
  if (!each) {
    const title = /^[^'"`]*(['"`])((?:\\.|(?!\1).)*)\1/.exec(text)
    return title ? title[2] : text.trim()
  }
  // A table's rows are not the title: the title is the first argument of the call after `.each(...)`.
  const end = each[1] === '(' ? closingParen(text, each.index + each[0].length - 1) : -1
  return /^\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/.exec(text.slice(end + 1))?.[2]
}

/** The index of the parenthesis that closes the one at `open`, skipping quoted text; -1 when unclosed. */
function closingParen(text: string, open: number): number {
  let depth = 0
  let quote = ''
  for (let i = open; i < text.length; i += 1) {
    const char = text[i]!
    if (quote) {
      if (char === '\\') i += 1
      else if (char === quote) quote = ''
    } else if (char === "'" || char === '"' || char === '`') quote = char
    else if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

const MAX_REMOVAL_DIFF = 100_000

function removed(
  patch: string | undefined,
  file: DiffFile,
  line?: { line: number; text: string },
): Hit {
  const where = line ? { line: line.line, text: `-${hitLine(line.text, 120)}` } : {}
  const target = line
    ? `Removed test at old line ${line.line}: -${maskSecrets(line.text)}`
    : 'All removed tests in this deleted file'
  return {
    check: 'tradeoff',
    rule: 'removes a test',
    file: file.path,
    ...where,
    ...(patch === undefined
      ? { answer: 'escalate' }
      : {
          answer: 'uncertain',
          context: [`Target file (old path): ${maskSecrets(file.oldPath)}`, target],
          [removalPatch]: patch,
        }),
  }
}

/** The removed openers of a test file that no added opener in it pairs with, and its leftover added ones. */
function unpairedIn(file: DiffFile): { removed: DiffLine[]; added: DiffLine[] } {
  const openers = file.lines.filter((line) => OPENER.test(line.text))
  const pool = openers.filter((line) => line.kind === 'add')
  const unpaired = (same: (added: DiffLine) => boolean) => {
    const at = pool.findIndex(same)
    if (at >= 0) pool.splice(at, 1)
    return at < 0
  }
  const left = openers
    .filter((line) => line.kind === 'remove')
    .filter((line) => unpaired((added) => keyOf(added) === keyOf(line)))
    .filter((line) => {
      const key = crossKey(file, line)
      return key === undefined || unpaired((added) => crossKey(file, added) === key)
    })
    .filter((line) => unpaired((added) => added.block === line.block))
  return { removed: left, added: pool }
}

/**
 * A test taken out of the run by deleting it: a deleted test file, a test file moved out of the test
 * paths, or a removed line that opens a test. A removed opener that is added back in the same file, as when
 * a test moves, is not a hit, nor is one edited in place (a changed title or timeout). A test replaced by
 * another test elsewhere in the file is a hit. A removed opener that another test file of the same diff
 * adds with the same title is a move between files, not a hit; a deleted test file is a hit unless
 * it holds openers and every one of them moved.
 */
export function removalHits(
  files: readonly DiffFile[],
  diff: string,
  isTest: (path: string) => boolean,
): Hit[] {
  const tests = files.filter((file) => isTest(file.path))
  const patch =
    diff.length > MAX_REMOVAL_DIFF ? undefined : diff.split('\n').map(maskSecrets).join('\n')
  const left = new Map(tests.map((file) => [file, unpairedIn(file)]))
  const elsewhere = [...left].flatMap(([file, entry]) =>
    entry.added.map((line) => ({ file, line })),
  )
  const moved = (from: DiffFile, line: DiffLine) => {
    const key = crossKey(from, line)
    const at = key === undefined ? -1 : elsewhere.findIndex((a) => crossKey(a.file, a.line) === key)
    if (at >= 0) elsewhere.splice(at, 1)
    return at >= 0
  }
  // Consume exact moves before considering replacements, regardless of file order.
  const remaining = new Map(
    tests.map((file) => [file, left.get(file)!.removed.filter((line) => !moved(file, line))]),
  )
  return files.flatMap((file) => {
    const unmoved = remaining.get(file) ?? []
    if (file.status === 'deleted') {
      const gone = left.get(file)?.removed ?? []
      const stays = gone.length === 0 || unmoved.length > 0
      return isTest(file.path) && stays
        ? [removed(elsewhere.length && gone.length ? patch : undefined, file)]
        : []
    }
    if (file.status === 'renamed' && isTest(file.oldPath) && !isTest(file.path)) {
      return [removed(undefined, file)]
    }
    return unmoved.map((line) => removed(patch, file, line))
  })
}
