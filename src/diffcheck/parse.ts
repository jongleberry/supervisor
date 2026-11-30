import type { DiffFile } from './types.js'

const DIFF_HEADER = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

/** Reads a git unified diff, such as GitHub's, into its files and their changed lines. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = []
  let file: DiffFile | undefined
  let inHunk = false
  let oldLine = 0
  let newLine = 0
  let block = 0
  for (const raw of diff.split('\n')) {
    const header = DIFF_HEADER.exec(raw)
    if (header) {
      file = { path: header[2]!, oldPath: header[1]!, status: 'modified', lines: [] }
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
    } else if (!inHunk) {
      if (raw.startsWith('new file mode')) file.status = 'added'
      else if (raw.startsWith('deleted file mode')) file.status = 'deleted'
      else if (raw.startsWith('rename from ')) {
        file.status = 'renamed'
        file.oldPath = raw.slice('rename from '.length)
      } else if (raw.startsWith('rename to ')) file.path = raw.slice('rename to '.length)
    } else if (raw.startsWith('+')) {
      file.lines.push({ kind: 'add', line: newLine, text: raw.slice(1), block })
      newLine += 1
    } else if (raw.startsWith('-')) {
      file.lines.push({ kind: 'remove', line: oldLine, text: raw.slice(1), block })
      oldLine += 1
    } else if (raw.startsWith(' ')) {
      oldLine += 1
      newLine += 1
      block += 1
    }
  }
  return files
}
