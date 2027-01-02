import { isObject, type Json } from '../lib/json.js'

export type PlanEntry = {
  prompt: string
  /** The rotation lap this run belongs to. */
  lap: number
  /** True when `runs` already holds a run of this prompt at that lap or later. */
  skip: boolean
}

export type PromptPlan = {
  /** The entry the rotation starts at: `next`, or the first entry when it is unset or gone. */
  next: string
  /** The lap of `next`. Entries that wrap past the end of the list are on the lap after. */
  lap: number
  window: PlanEntry[]
  /** The entry after the window and its lap: what `next` and its lap become once the window is done. */
  after: { prompt: string; lap: number }
  /** The window entries to run now: not skipped, and within `budget` when one is given. */
  select: string[]
}

/** Order by repository (`<owner>/<repo>`), then path, by code point. */
function compare(a: string, b: string): number {
  const [repoA, ...pathA] = a.split(':')
  const [repoB, ...pathB] = b.split(':')
  if (repoA !== repoB) {
    return repoA! < repoB! ? -1 : 1
  }
  return pathA.join(':') < pathB.join(':') ? -1 : 1
}

/** The latest lap of each prompt in `runs`; entries without an integer `lap` are ignored. */
function latestLaps(runs: Json[]): Map<string, number> {
  const latest = new Map<string, number>()
  for (const run of runs) {
    if (isObject(run) && typeof run.prompt === 'string' && Number.isSafeInteger(run.lap)) {
      latest.set(run.prompt, Math.max(latest.get(run.prompt) ?? 0, run.lap as number))
    }
  }
  return latest
}

/**
 * Plan one rotation sweep from the sorted prompt list, `next`, its stored `lap` and `runs`.
 *
 * `lap` is the lap of `next`, stored by `sp-record` and `sp-next`. The run history cannot answer
 * it: it keeps only the last `history` runs, and it cannot tell an entry that finished early in
 * this lap from one that finished in the last lap. When `lap` is absent (state from an older CLI)
 * or `next` is not in the list, the lap is derived once from the history, as follows.
 *
 * The rotation visits the sorted list in order, one lap per pass. With `next` at index `s`, the
 * entries before `s` finished the current lap `L`, and the entries from `s` on finished at most
 * `L - 1`, except those that finished early, which carry `L`. So `L` is at least the latest lap
 * of `next` plus one, and at least the latest lap of every other entry. The smallest such `L` is
 * the lap of `next`. A prompt that already ran in its lap is skipped, whatever `quota` was when
 * it ran, so lowering `quota` mid-rotation never runs a finished prompt twice in a lap.
 */
export function planPrompts(input: {
  entries: string[]
  next: string | undefined
  lap?: number | undefined
  runs: Json[]
  quota: number
  budget?: number | undefined
}): PromptPlan | undefined {
  const list = [...new Set(input.entries)].sort(compare)
  if (list.length === 0) {
    return undefined
  }
  const start = Math.max(0, input.next === undefined ? 0 : list.indexOf(input.next))
  const latest = latestLaps(input.runs)
  const lapOf = (prompt: string): number => latest.get(prompt) ?? 0
  const stored = input.next !== undefined && list.includes(input.next) ? input.lap : undefined
  const lap =
    stored ??
    Math.max(
      1,
      lapOf(list[start]!) + 1,
      ...list.map((prompt, index) => (index === start ? 0 : lapOf(prompt))),
    )
  const lapAt = (offset: number): number => (start + offset >= list.length ? lap + 1 : lap)
  // Entries that already ran in their lap do not use up the quota, so the window reaches past them.
  const window: PlanEntry[] = []
  let offset = 0
  for (let active = 0; offset < list.length && active < input.quota; offset++) {
    const prompt = list[(start + offset) % list.length]!
    const skip = lapOf(prompt) >= lapAt(offset)
    window.push({ prompt, lap: lapAt(offset), skip })
    active += skip ? 0 : 1
  }
  const select = window
    .filter((entry) => !entry.skip)
    .map((entry) => entry.prompt)
    .slice(0, input.budget ?? Infinity)
  const after = { prompt: list[(start + offset) % list.length]!, lap: lapAt(offset) }
  return { next: list[start]!, lap, window, after, select }
}
