import type { DiffFile, DiffLine } from './types.js'

/**
 * The changed lines that only moved within their own file: a line whose trimmed text is removed
 * and added again in the same file is net zero. Removals and additions pair one to one, so a second
 * copy of a removed line is still net-new. A line that leaves one file for another is never a move:
 * the other file may sit under other rules (a workflow, a migration, a script) and is not proved inert.
 */
export function movedLines(file: DiffFile): Set<DiffLine> {
  const byText = new Map<string, { add: DiffLine[]; remove: DiffLine[] }>()
  for (const line of file.lines) {
    const key = line.text.trim()
    const entry = byText.get(key) ?? { add: [], remove: [] }
    entry[line.kind].push(line)
    byText.set(key, entry)
  }
  const moved = new Set<DiffLine>()
  for (const { add, remove } of byText.values()) {
    const pairs = Math.min(add.length, remove.length)
    for (const line of [...add.slice(0, pairs), ...remove.slice(0, pairs)]) moved.add(line)
  }
  return moved
}
