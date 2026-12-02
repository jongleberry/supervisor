import { hitLine } from './secrets.js'

import type { DiffFile, DiffLine, Hit } from './types.js'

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
const keyOf = (text: string) => TITLED.exec(text)?.[0].trim() ?? text.trim()

function removed(rule: string, file: DiffFile, line?: { line: number; text: string }): Hit {
  const where = line ? { line: line.line, text: `-${hitLine(line.text, 120)}` } : {}
  return { check: 'tradeoff', rule, file: file.path, answer: 'escalate', ...where }
}

/**
 * A test taken out of the run by deleting it: a deleted test file, a test file moved out of the test
 * paths, or a removed line that opens a test. A removed opener that is added back in the same file, as when
 * a test moves, is not a hit, nor is one edited in place (a changed title or timeout). A test replaced by
 * another test elsewhere in the file is a hit.
 */
export function removalHits(file: DiffFile, isTest: (path: string) => boolean): Hit[] {
  if (file.status === 'deleted') return isTest(file.path) ? [removed('removes a test', file)] : []
  if (file.status === 'renamed' && isTest(file.oldPath) && !isTest(file.path)) {
    return [removed('removes a test', file)]
  }
  if (!isTest(file.path)) return []
  const openers = file.lines.filter((line) => OPENER.test(line.text))
  const pool = openers.filter((line) => line.kind === 'add')
  const unpaired = (same: (added: DiffLine) => boolean) => {
    const at = pool.findIndex(same)
    if (at >= 0) pool.splice(at, 1)
    return at < 0
  }
  return openers
    .filter((line) => line.kind === 'remove')
    .filter((line) => unpaired((added) => keyOf(added.text) === keyOf(line.text)))
    .filter((line) => unpaired((added) => added.block === line.block))
    .map((line) => removed('removes a test', file, line))
}
