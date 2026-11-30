import { hitLine } from './secrets.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** One setting on a changed line: `key` names it, `value` is its number, or `null` when unreadable. */
export interface Entry {
  key: string
  value: number | null
  line: DiffLine
}

export function hit(rule: string, file: DiffFile, line: DiffLine, note = ''): Hit {
  const text = `+${hitLine(line.text, 120)}${note ? ` (${note})` : ''}`
  return { check: 'tradeoff', rule, file: file.path, line: line.line, text }
}

/**
 * The added entries that are not proved to have stayed the same or gone down. An added entry is proved
 * only by a removed entry of the same key whose value is known and at least as large; each removed entry
 * proves one. An unreadable value, a new key and an unpaired entry are all unproved. An added value of 0
 * adds nothing, so it is never reported (a timeout of 0 is read as the largest, so it is never 0 here).
 */
function unproved(
  added: readonly Entry[],
  removed: readonly Entry[],
): { add: Entry; old: Entry | undefined }[] {
  const pool = [...removed]
  const known = added
    .filter((entry) => entry.value !== null && entry.value > 0)
    .sort((a, b) => Number(b.value! > a.value!) - Number(b.value! < a.value!))
  const proved = new Set<Entry>()
  for (const entry of known) {
    const matches = pool.filter(
      (old) => old.key === entry.key && old.value !== null && old.value >= entry.value!,
    )
    const best = matches.sort(
      (a, b) => Number(a.value! > b.value!) - Number(a.value! < b.value!),
    )[0]
    if (best === undefined) continue
    pool.splice(pool.indexOf(best), 1)
    proved.add(entry)
  }
  return added
    .filter((entry) => entry.value !== 0 && !proved.has(entry))
    .map((add) => ({ add, old: removed.find((old) => old.key === add.key) }))
}

/** Hits for every changed setting of a file, block by block, that is not proved unraised; `unpaired` is the note when nothing was removed. */
export function changeHits(
  file: DiffFile,
  rule: string,
  entriesOf: (line: DiffLine) => Entry[],
  unpaired = '',
): Hit[] {
  const hits: Hit[] = []
  for (const lines of Map.groupBy(file.lines, (line) => line.block).values()) {
    const removed = lines.filter((line) => line.kind === 'remove').flatMap(entriesOf)
    const added = lines.filter((line) => line.kind === 'add').flatMap(entriesOf)
    const reported = new Set<DiffLine>()
    for (const { add, old } of unproved(added, removed)) {
      if (reported.has(add.line)) continue
      reported.add(add.line)
      hits.push(hit(rule, file, add.line, old ? `was: ${hitLine(old.line.text, 80)}` : unpaired))
    }
  }
  return hits
}
