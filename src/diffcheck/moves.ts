import type { DiffFile, DiffLine } from './types.js'

/**
 * The changed lines that only moved: a line whose trimmed text is removed somewhere in the diff and
 * added unchanged somewhere else (another place or another file) is net zero. Removals and additions
 * pair one to one, so adding a second copy of a removed line is still a net-new line.
 */
export function movedLines(files: readonly DiffFile[]): Set<DiffLine> {
  const byText = new Map<string, { add: DiffLine[]; remove: DiffLine[] }>()
  for (const file of files) {
    for (const line of file.lines) {
      const key = line.text.trim()
      const entry = byText.get(key) ?? { add: [], remove: [] }
      entry[line.kind].push(line)
      byText.set(key, entry)
    }
  }
  const moved = new Set<DiffLine>()
  for (const { add, remove } of byText.values()) {
    const pairs = Math.min(add.length, remove.length)
    for (const line of [...add.slice(0, pairs), ...remove.slice(0, pairs)]) moved.add(line)
  }
  return moved
}
