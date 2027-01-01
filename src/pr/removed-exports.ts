import { parseFramed } from '../diffcheck/syntax.js'
import { exportAlone, exportedIn, isExport, rowOf } from './export-reader.js'

interface Side {
  lines: string[]
  /** The indexes of the changed lines. */
  changed: Set<number>
}

interface Hunk {
  /** The line above the hunk that Git names in its header, when it opens an export. */
  heading: string
  before: Side
  after: Side
}

function hunksOf(lines: readonly string[]): Hunk[] {
  const side = (): Side => ({ lines: [], changed: new Set() })
  const hunks: Hunk[] = []
  for (const line of lines) {
    if (line.startsWith('@@')) {
      const heading = line.replace(/^@@[^@]*@@ ?/, '')
      hunks.push({
        heading: heading.startsWith('export') ? `${heading}\n` : '',
        before: side(),
        after: side(),
      })
      continue
    }
    const hunk = hunks.at(-1)!
    const sides = { '-': [hunk.before], '+': [hunk.after], ' ': [hunk.before, hunk.after] }
    for (const { lines: text, changed } of sides[line[0] as '-' | '+' | ' '] ?? []) {
      const at = text.push(line.slice(1)) - 1
      if (line[0] !== ' ') changed.add(at)
    }
  }
  return hunks
}

/** The exports of a side, with its rows, and which of those rows changed. */
function exportsOf(path: string, side: Side, heading: string) {
  const frames = [heading, ''].flatMap((open) => [[open, ''] as const, [open, '}'] as const])
  const { root, before, unread } = parseFramed(path, side.lines.join('\n'), frames)
  const lines = before === '' ? side.lines : [before.trimEnd(), ...side.lines]
  const above = lines.length - side.lines.length
  const { names, cut } = exportedIn(root)
  const read = new Set(names.map(({ header }) => header))
  const isUnread = (row: number) =>
    unread.some((node) => rowOf(node) <= row && row <= node.range().end.line)
  for (const [at, line] of lines.entries()) {
    if (!isExport(line) || read.has(at) || !isUnread(at)) continue
    const next = lines.findIndex((other, row) => row > at && isExport(other))
    const alone = exportAlone(path, lines.slice(at, next < 0 ? undefined : next))
    names.push(
      ...alone.names.map(({ name, row, header }) => ({ name, row: row + at, header: header + at })),
    )
    cut.push(...alone.cut.map((row) => row + at))
  }
  names.sort((one, other) => one.row - other.row)
  return { names, cut, isChanged: (row: number) => side.changed.has(row - above) }
}

/** The exports that the hunks of a file ast-grep reads remove and do not add back, and whether one could not be read. */
export function removedExports(
  lines: readonly string[],
  path: string,
): { names: string[]; unread: boolean } {
  const hunks = hunksOf(lines)
  const removed = hunks.map(({ before, heading }) => exportsOf(path, before, heading))
  const after = hunks.map(({ after: side, heading }) => exportsOf(path, side, heading))
  const added = new Set<string>()
  const kept = new Set<string>()
  for (const { names, isChanged } of after)
    for (const { name, row, header } of names) {
      kept.add(name)
      if (isChanged(row) || isChanged(header)) added.add(name)
    }
  // A name on an unchanged line is removed when its `export` is, unless another one now exports it.
  const names = removed.flatMap(({ names: all, isChanged }) =>
    all.filter(({ name, row, header }) =>
      isChanged(row) ? !added.has(name) : isChanged(header) && !kept.has(name),
    ),
  )
  return {
    names: [...new Set(names.map(({ name }) => name))],
    unread: removed.some(({ cut, isChanged }) => cut.some(isChanged)),
  }
}
