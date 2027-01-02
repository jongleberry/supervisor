import { unquotePath } from './path.js'
import type { DiffFile, DiffLine } from './types.js'

const DIFF_HEADER = 'diff --git '
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/** A header or `---`/`+++` path: unquoted, without the `a/` or `b/` prefix and the tab Git adds after a space. */
const sidePath = (raw: string) => unquotePath(raw.split('\t', 1)[0]!).slice(2)

/**
 * The old and new path of a `diff --git` line, or undefined for any line that is not one. Git quotes a path
 * that holds a quote, so an unquoted old path ends at the first `b/` after a space. Nothing here
 * backtracks: the diff is the author's text, and a slow pattern would let one line stall a check.
 */
function headerPaths(line: string): [string, string] | undefined {
  // Git quotes a path that holds a CR, so a bare one is a converted line ending. Kept, it would be
  // part of the path, and no path rule would match.
  if (!line.startsWith(DIFF_HEADER) || line.endsWith('\r')) return undefined
  const paths = line.slice(DIFF_HEADER.length)
  const quoted = /^"(?:[^"\\]|\\.)*"(?= )/.exec(paths)?.[0]
  const split = quoted?.length ?? paths.search(/ "?b\/./)
  const [from, to] = [paths.slice(0, split), paths.slice(split + 1)]
  const whole = (path: string, side: string) =>
    path.startsWith(`"${side}/`) ? path.endsWith('"') : path.startsWith(`${side}/`)
  return split > 0 && whole(from, 'a') && whole(to, 'b')
    ? [sidePath(from), sidePath(to)]
    : undefined
}

/** The text of each file's part of a diff, in the order `parseDiff` gives the files. */
export function sectionsOf(diff: string): string[] {
  const starts: number[] = []
  let at = 0
  for (const line of diff.split('\n')) {
    if (headerPaths(line)) starts.push(at)
    at += line.length + 1
  }
  return starts.map((start, index) => diff.slice(start, starts[index + 1]))
}

/** The lines of one side of a hunk so far, and which of them changed. */
interface Side {
  lines: string[]
  changed: Set<number>
}

const newSide = (): Side => ({ lines: [], changed: new Set() })

function changed(
  kind: 'add' | 'remove',
  line: number,
  text: string,
  block: number,
  side: Side,
): DiffLine {
  const at = side.lines.push(text) - 1
  side.changed.add(at)
  return { kind, line, text, block, side: side.lines, at, changed: side.changed }
}

/** Reads a git unified diff, such as GitHub's, into its files and their changed lines. Throws on a diff it cannot read whole. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = []
  let file: DiffFile | undefined
  let inHunk = false
  let oldLine = 0
  let newLine = 0
  let oldLeft = 0
  let newLeft = 0
  let block = 0
  let before = newSide()
  let after = newSide()
  const closeHunk = () => {
    if (inHunk && (oldLeft !== 0 || newLeft !== 0)) {
      throw new Error(
        `The diff is truncated: a hunk of ${file!.path} ends before its counted lines`,
      )
    }
  }
  for (const raw of diff.split('\n')) {
    const header = headerPaths(raw)
    if (header) {
      closeHunk()
      file = {
        path: header[1],
        oldPath: header[0],
        status: 'modified',
        lines: [],
      }
      files.push(file)
      inHunk = false
      block += 1
      continue
    }
    // Skipped, it would give this file's lines to the file before it, and one of the two would go unchecked.
    if (raw.startsWith(DIFF_HEADER) || raw.trimEnd() === DIFF_HEADER.trimEnd()) {
      throw new Error(
        `The diff has a file header that cannot be read: ${JSON.stringify(raw.slice(0, 200))}`,
      )
    }
    if (!file) continue
    const hunk = HUNK_HEADER.exec(raw)
    if (hunk) {
      closeHunk()
      oldLine = Number(hunk[1])
      newLine = Number(hunk[3])
      oldLeft = Number(hunk[2] ?? 1)
      newLeft = Number(hunk[4] ?? 1)
      inHunk = true
      block += 1
      before = newSide()
      after = newSide()
    } else if (!inHunk) {
      if (raw.startsWith('new file mode')) file.status = 'added'
      else if (raw.startsWith('deleted file mode')) file.status = 'deleted'
      else if (raw.startsWith('rename from ')) {
        file.status = 'renamed'
        file.oldPath = unquotePath(raw.slice('rename from '.length))
      } else if (raw.startsWith('rename to '))
        file.path = unquotePath(raw.slice('rename to '.length))
      else if (raw.startsWith('--- ') && raw !== '--- /dev/null')
        file.oldPath = sidePath(raw.slice(4))
      else if (raw.startsWith('+++ ') && raw !== '+++ /dev/null') file.path = sidePath(raw.slice(4))
    } else if (raw[0] === '+' || raw[0] === '-' || raw[0] === ' ') {
      if (raw[0] !== '+') oldLeft -= 1
      if (raw[0] !== '-') newLeft -= 1
      if (oldLeft < 0 || newLeft < 0) {
        throw new Error(`The diff has more lines than a hunk header of ${file.path} counts`)
      }
      const text = raw.slice(1)
      if (raw[0] === '+') {
        file.lines.push(changed('add', newLine, text, block, after))
        newLine += 1
      } else if (raw[0] === '-') {
        file.lines.push(changed('remove', oldLine, text, block, before))
        oldLine += 1
      } else {
        before.lines.push(text)
        after.lines.push(text)
        oldLine += 1
        newLine += 1
        block += 1
      }
    }
  }
  closeHunk()
  if (files.length === 0 && diff.trim() !== '') {
    throw new Error("The diff is not a git unified diff: it has no 'diff --git' header")
  }
  return files
}
