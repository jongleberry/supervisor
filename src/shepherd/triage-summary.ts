/** The part of pr-shepherd's triage details that the policy check names. All fields are optional. */
export interface TriageItems {
  threads?: { id: string }[]
  resolutionOnlyThreads?: { id: string }[]
  actionableComments?: { id: string }[]
  reviewSummaryIds?: string[]
  changesRequestedReviews?: { id: string }[]
}

const MAX_IDS = 5

const CATEGORIES: [keyof TriageItems, string][] = [
  ['threads', 'review threads'],
  ['resolutionOnlyThreads', 'threads to resolve'],
  ['actionableComments', 'comments'],
  ['reviewSummaryIds', 'review summaries to minimize'],
  ['changesRequestedReviews', 'changes-requested reviews'],
]

function ids(entries: ({ id: string } | string)[]): string {
  const names = entries.map((entry) => (typeof entry === 'string' ? entry : entry.id))
  const shown = names.slice(0, MAX_IDS).join(', ')
  return names.length > MAX_IDS ? `${shown}, and ${names.length - MAX_IDS} more` : shown
}

/**
 * One line naming the items pr-shepherd's triage holds the head for, so a version mismatch (one
 * version counts a resolved review summary as triage, another does not) shows without reading
 * pr-shepherd's output. Undefined when it lists nothing.
 */
export function triageSummary(triage: TriageItems): string | undefined {
  const parts = CATEGORIES.flatMap(([key, label]) => {
    const entries = (triage[key] ?? []) as ({ id: string } | string)[]
    return entries.length === 0 ? [] : [`${label}: ${ids(entries)}`]
  })
  return parts.length === 0 ? undefined : `triage items: ${parts.join('; ')}`
}
