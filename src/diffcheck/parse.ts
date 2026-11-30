import { unquotePath } from './path.js'
import type { DiffFile } from './types.js'

const DIFF_HEADER = /^diff --git ("a\/.+"|a\/.+?) ("b\/.+"|b\/.+)$/
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/** A header or `---`/`+++` path: unquoted, without the `a/` or `b/` prefix and the tab Git adds after a space. */
const sidePath = (raw: string) => unquotePath(raw.replace(/\t.*$/, '')).slice(2)

const changed = (
  kind: 'add' | 'remove',
  line: number,
  text: string,
  block: number,
  side: string[],
) => ({ kind, line, text, block, side, at: side.length - 1 })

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
  let oldSide: string[] = []
  let newSide: string[] = []
  const closeHunk = () => {
    if (inHunk && (oldLeft !== 0 || newLeft !== 0)) {
      throw new Error(
        `The diff is truncated: a hunk of ${file!.path} ends before its counted lines`,
      )
    }
  }
  for (const raw of diff.split('\n')) {
    const header = DIFF_HEADER.exec(raw)
    if (header) {
      closeHunk()
      file = {
        path: sidePath(header[2]!),
        oldPath: sidePath(header[1]!),
        status: 'modified',
        lines: [],
      }
      files.push(file)
      inHunk = false
      block += 1
      continue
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
      oldSide = []
      newSide = []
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
        newSide.push(text)
        file.lines.push(changed('add', newLine, text, block, newSide))
        newLine += 1
      } else if (raw[0] === '-') {
        oldSide.push(text)
        file.lines.push(changed('remove', oldLine, text, block, oldSide))
        oldLine += 1
      } else {
        oldSide.push(text)
        newSide.push(text)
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
