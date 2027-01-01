import { hitLine, maskSecrets } from './secrets.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** One setting on a changed line: `key` names it, `value` is its number, or `null` when unreadable. */
export interface Entry {
  key: string
  value: number | null
  line: DiffLine
  /** A fixture option: asked about even when its value is unreadable. */
  ask?: boolean
  /** The code around it is not in the hunk or could not be read, so a raise of it is asked about too. */
  cut?: boolean
  /**
   * What text no parser read sets. Its key holds the whole line, so a comment added to the line changes the
   * key: the name finds the line it replaced, and it is never asked about as new when that is not clear.
   */
  name?: string
}

export function hit(rule: string, file: DiffFile, line: DiffLine, note = ''): Hit {
  const text = `+${hitLine(line.text, 120)}${note ? ` (${note})` : ''}`
  return { check: 'tradeoff', rule, file: file.path, answer: 'escalate', line: line.line, text }
}

const COMMENT = /^\s*(?:\/\/|#|\*|\/\*)/
export const isComment = (text: string) => COMMENT.test(text)

/** Lines kept on each side of an uncertain hit. */
const NEAR = 3

/** A line as the classifier sees it: masked and cut to 200 characters. */
const masked = (text: string): string => maskSecrets(text).trimEnd().slice(0, 200)

/** A context line: masked and cut, without a trailing comment. */
const shown = (text: string): string =>
  masked(text)
    .replace(/\s(?:#|\/\/).*$/, '')
    .trimEnd()

/**
 * The hit line, exactly as written, and the lines near it on its side of the hunk, without comments or
 * trailing comments. The line it replaces, when there is one, comes just before it. The hit line keeps its
 * comment: a `//` inside a string must not hide a number.
 */
function nearLines(line: DiffLine, old?: DiffLine): string[] {
  const from = Math.max(0, line.at - NEAR)
  return line.side
    .slice(from, line.at + NEAR + 1)
    .map((text, i) => ({ text, hit: from + i === line.at }))
    .filter(({ text, hit }) => hit || !isComment(text))
    .flatMap(({ text, hit }) =>
      hit ? [...(old ? [`-${masked(old.text)}`] : []), `+${masked(text)}`] : [` ${shown(text)}`],
    )
}

/**
 * Ask about an added entry with nothing to compare, or one whose surroundings could not be read.
 * The classifier must see the whole hit line, and the whole line it replaced, since the detector read
 * their numbers from the raw lines: when masking or the cut changed either, the hit escalates instead.
 */
export function asked(
  rule: string,
  file: DiffFile,
  line: DiffLine,
  note = '',
  old?: DiffLine,
): Hit {
  const whole = ({ text }: DiffLine) => masked(text) === text.trimEnd()
  if (!whole(line) || (old && !whole(old))) return hit(rule, file, line, note)
  return { ...hit(rule, file, line, note), answer: 'uncertain', context: nearLines(line, old) }
}

/**
 * The added entries that are not proved to have stayed the same or gone down. An added entry is proved
 * only by a removed entry of the same key whose value is known and at least as large; each removed entry
 * proves one. An unreadable value, a new key and an unpaired entry are all unproved. An added value of 0
 * adds nothing, so it is never reported (a timeout of 0 is read as the largest, so it is never 0 here).
 * `old` is a removed entry that proved nothing: one that did would make a raise look like a decrease. When a
 * number of a named entry cannot be read, `old` is given only when no other line could be the one replaced.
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
  const found = added.filter((entry) => entry.value !== 0 && !proved.has(entry))
  /** The lines an entry may have replaced: those of its key, or else of its name. */
  const byKey = Map.groupBy(pool, ({ key }) => key)
  const byName = Map.groupBy(pool, ({ name }) => name)
  const traced = found.map((add) => ({
    add,
    olds: byKey.get(add.key) ?? (add.name === undefined ? [] : (byName.get(add.name) ?? [])),
  }))
  const claims = new Map<Entry, number>()
  for (const old of traced.flatMap(({ olds }) => olds)) claims.set(old, (claims.get(old) ?? 0) + 1)
  return traced.map(({ add, olds }) => {
    const [old, ...others] = olds
    const known = add.value !== null && [old, ...others].every((entry) => entry?.value != null)
    const clear =
      old === undefined ||
      add.name === undefined ||
      (known && old.key === add.key) ||
      (others.length === 0 && claims.get(old) === 1)
    return { add, old: clear ? old : undefined }
  })
}

/** Entries with the same key on one line, told apart by their order: one must not prove another unraised. */
function numbered(entries: readonly Entry[]): Entry[] {
  const seen = new Map<string, number>()
  return entries.map((entry) => {
    const nth = seen.get(entry.key) ?? 0
    seen.set(entry.key, nth + 1)
    return { ...entry, key: `${entry.key} ${nth}` }
  })
}

/**
 * Hits for every changed setting of a file, block by block, that is not proved unraised; `unpaired` is the
 * note when nothing was removed. Unless `ask` is `never`, an entry marked `cut` is `uncertain`, not
 * `escalate`, unless its name was removed and it is not clear which line it replaced. With `new`, so is a new value with nothing removed to compare when it is readable or its
 * entry is marked `ask`.
 */
export function changeHits(
  file: DiffFile,
  rule: string,
  read: (line: DiffLine) => Entry[],
  unpaired = '',
  ask: 'never' | 'cut' | 'new' = 'never',
): Hit[] {
  const hits: Hit[] = []
  const entriesOf = (line: DiffLine) => numbered(read(line))
  // A setting removed anywhere in the file had an earlier value, even when it moved past an unchanged
  // line or into another hunk: its raise is never new.
  const gone = file.lines.filter((line) => line.kind === 'remove').flatMap(entriesOf)
  const removedKeys = new Set(gone.map(({ key }) => key))
  const removedNames = new Set(gone.flatMap(({ name }) => name ?? []))
  for (const lines of Map.groupBy(file.lines, (line) => line.block).values()) {
    const removed = lines.filter((line) => line.kind === 'remove').flatMap(entriesOf)
    const added = lines.filter((line) => line.kind === 'add').flatMap(entriesOf)
    // A line is uncertain only when every unproved entry on it is marked `cut`, or is new and either a
    // finite number (0 means off, the largest) or marked `ask`: one entry that must escalate makes the
    // whole line escalate, whatever order they come in.
    for (const found of Map.groupBy(unproved(added, removed), ({ add }) => add.line).values()) {
      const { add } = found[0]!
      const old = found.find((entry) => entry.old)?.old
      const note = old ? `was: ${hitLine(old.line.text, 80)}` : unpaired
      // The classifier is shown one replaced line, so a line that took settings from two escalates.
      const olds = new Set(found.flatMap((entry) => entry.old?.line ?? []))
      const traced = found.every(({ add, old }) => old || !removedNames.has(add.name ?? ''))
      const readable = found.every(
        (entry) =>
          entry.add.cut === true ||
          (ask === 'new' &&
            !entry.old &&
            !removedKeys.has(entry.add.key) &&
            (Number.isFinite(entry.add.value) || entry.add.ask === true)),
      )
      hits.push(
        ask !== 'never' && traced && olds.size < 2 && readable
          ? asked(rule, file, add.line, note, old?.line)
          : hit(rule, file, add.line, note),
      )
    }
  }
  return hits
}
