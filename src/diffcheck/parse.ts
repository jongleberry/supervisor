import { unquotePath } from './path.js'
import type { DiffFile } from './types.js'

const DIFF_HEADER = /^diff --git ("a\/.+"|a\/.+?) ("b\/.+"|b\/.+)$/
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

/** A header or `---`/`+++` path: unquoted, without the `a/` or `b/` prefix and the tab Git adds after a space. */
const sidePath = (raw: string) => unquotePath(raw.replace(/\t.*$/, '')).slice(2)

/** Reads a git unified diff, such as GitHub's, into its files and their changed lines. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = []
  let file: DiffFile | undefined
  let inHunk = false
  let oldLine = 0
  let newLine = 0
  let block = 0
  let oldSide: string[] = []
  let newSide: string[] = []
  for (const raw of diff.split('\n')) {
    const header = DIFF_HEADER.exec(raw)
    if (header) {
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
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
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
    } else if (raw.startsWith('+')) {
      const text = raw.slice(1)
      newSide.push(text)
      file.lines.push({
        kind: 'add',
        line: newLine,
        text,
        block,
        side: newSide,
        at: newSide.length - 1,
      })
      newLine += 1
    } else if (raw.startsWith('-')) {
      const text = raw.slice(1)
      oldSide.push(text)
      file.lines.push({
        kind: 'remove',
        line: oldLine,
        text,
        block,
        side: oldSide,
        at: oldSide.length - 1,
      })
      oldLine += 1
    } else if (raw.startsWith(' ')) {
      oldSide.push(raw.slice(1))
      newSide.push(raw.slice(1))
      oldLine += 1
      newLine += 1
      block += 1
    }
  }
  return files
}
