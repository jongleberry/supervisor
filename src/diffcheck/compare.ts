import { hitLine, maskSecrets } from './secrets.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** One setting on a changed line: `key` names it, `value` is its number, or `null` when unreadable. */
export interface Entry {
  key: string
  value: number | null
  line: DiffLine
  /** A fixture option: asked about even when its value is unreadable. */
  ask?: boolean
}

export function hit(rule: string, file: DiffFile, line: DiffLine, note = ''): Hit {
  const text = `+${hitLine(line.text, 120)}${note ? ` (${note})` : ''}`
  return { check: 'tradeoff', rule, file: file.path, answer: 'escalate', line: line.line, text }
}

const COMMENT = /^\s*(?:\/\/|#|\*|\/\*)/
export const isComment = (text: string) => COMMENT.test(text)

/** Lines kept on each side of an uncertain hit. */
const NEAR = 3
export const HIT_WIDTH = 200
export const HIT_BUDGET = (2 * NEAR + 1) * HIT_WIDTH

/** A line as the classifier sees it: masked and cut to 200 characters. */
const masked = (text: string): string => maskSecrets(text).trimEnd().slice(0, HIT_WIDTH)

/** A context line: masked and cut, without a trailing comment. */
const shown = (text: string): string =>
  masked(text)
    .replace(/\s(?:#|\/\/).*$/, '')
    .trimEnd()

/**
 * The hit line, exactly as written, and the lines near it on its side of the hunk, without comments or
 * trailing comments. The hit line keeps its comment: a `//` inside a string must not hide a number.
 */
function nearLines(line: DiffLine): string[] {
  const from = Math.max(0, line.at - NEAR)
  return line.side
    .slice(from, line.at + NEAR + 1)
    .map((text, i) => ({ text, hit: from + i === line.at }))
    .filter(({ text, hit }) => hit || !isComment(text))
    .map(({ text, hit }) => (hit ? `+${masked(text)}` : ` ${shown(text)}`))
}

/**
 * An added entry with no removed entry of its key and a readable number, or marked `ask`, has nothing to compare: ask.
 * The classifier must see the whole hit line, since the detector read its number from the raw line:
 * when masking or the cut changed it, the hit escalates instead.
 */
function asked(rule: string, file: DiffFile, line: DiffLine, note: string): Hit {
  if (masked(line.text) !== line.text.trimEnd()) return hit(rule, file, line, note)
  return { ...hit(rule, file, line, note), answer: 'uncertain', context: nearLines(line) }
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

/**
 * Hits for every changed setting of a file, block by block, that is not proved unraised; `unpaired` is the
 * note when nothing was removed. With `ask`, a new value with nothing removed to compare is `uncertain`, not
 * `escalate`, when it is readable or its entry is marked `ask`.
 */
export function changeHits(
  file: DiffFile,
  rule: string,
  entriesOf: (line: DiffLine) => Entry[],
  unpaired = '',
  ask = false,
): Hit[] {
  const hits: Hit[] = []
  // A setting removed anywhere in the file had an earlier value, even when it moved past an unchanged
  // line or into another hunk: its raise is never new.
  const removedKeys = new Set(
    file.lines
      .filter((line) => line.kind === 'remove')
      .flatMap((line) => entriesOf(line).map((e) => e.key)),
  )
  for (const lines of Map.groupBy(file.lines, (line) => line.block).values()) {
    const removed = lines.filter((line) => line.kind === 'remove').flatMap(entriesOf)
    const added = lines.filter((line) => line.kind === 'add').flatMap(entriesOf)
    // A line is uncertain only when every unproved entry on it is new and a finite number (0 means off,
    // the largest) or marked `ask`: one entry that must escalate makes the whole line escalate, whatever order they come in.
    for (const found of Map.groupBy(unproved(added, removed), ({ add }) => add.line).values()) {
      const { add, old } = found[0]!
      const note = old ? `was: ${hitLine(old.line.text, 80)}` : unpaired
      const readable = found.every(
        (entry) =>
          !entry.old &&
          !removedKeys.has(entry.add.key) &&
          (Number.isFinite(entry.add.value) || entry.add.ask === true),
      )
      hits.push(
        ask && readable ? asked(rule, file, add.line, note) : hit(rule, file, add.line, note),
      )
    }
  }
  return hits
}
