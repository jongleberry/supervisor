/** Words an agent is likely to try that name a subcommand but are too far from it to match. */
const ALIASES: Record<string, string> = { get: 'show' }

/** The number of single-character edits between two words. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (const [i, char] of [...a].entries()) {
    const next = [i + 1]
    for (const [j, other] of [...b].entries()) {
      next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (char === other ? 0 : 1)))
    }
    row = next
  }
  return row.at(-1)!
}

/** The known subcommand closest to `name` (within two edits), or undefined when none is close. */
export function closestSubcommand(name: string, known: string[]): string | undefined {
  if (Object.hasOwn(ALIASES, name)) {
    return ALIASES[name]
  }
  const [best] = known
    .map((word) => ({ word, score: distance(name, word) }))
    .sort((a, b) => a.score - b.score)
  return best!.score <= 2 ? best!.word : undefined
}
