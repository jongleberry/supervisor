import { ghObjects } from '../policy/facts-gh.js'
import type { RunProcess } from '../state/process.js'
import { PER_PAGE } from './rest.js'

/** Search pages read: a period whose coordinating issues fill them all is reported as not covered. */
export const MAX_SEARCH_PAGES = 2
const VERDICT = /^[ \t]*Test-plan verdict:[ \t]*(not missed|missed|unknown)\b/gim

export type Verdict = 'missed' | 'not missed' | 'unknown'

export interface IssueVerdict {
  number: number
  verdict: Verdict
}

/** The last `Test-plan verdict:` line of a text, or undefined. */
function verdictOf(body: string): Verdict | undefined {
  const found = [...body.matchAll(VERDICT)].at(-1)
  return found === undefined ? undefined : (found[1]!.toLowerCase() as Verdict)
}

/** Verdicts come from people with write access, never from an outside commenter on a public issue. */
const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])
const trusted = (item: Record<string, unknown>) => TRUSTED.has(String(item.assoc))

const inPeriod = (time: string, from: string, to: string) => time >= from && time < to

/**
 * The verdicts of the coordinating issues updated since the period began, open or closed, one per
 * issue: the newest `Test-plan verdict:` line written in `[from, to)`. A comment counts by its own
 * time; the issue body counts when the issue was created in the period. The search and each
 * comment read are bounded by the period's start and a page cap; `gaps` says when a cap was hit.
 */
export async function readVerdicts(
  run: RunProcess,
  repository: string,
  from: string,
  to: string,
): Promise<{ verdicts: IssueVerdict[]; gaps: string[] }> {
  const gaps: string[] = []
  const query = `repo:${repository} is:issue "Failing test file:" in:body updated:>=${from.slice(0, 10)}`
  const issues: Array<Record<string, unknown>> = []
  for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
    const endpoint = `search/issues?q=${encodeURIComponent(query)}&per_page=${PER_PAGE}&page=${page}`
    const jq =
      '{incomplete: .incomplete_results, items: [.items[] | {number, created: .created_at, assoc: .author_association, body}]}'
    const [result] = await ghObjects(run, endpoint, jq)
    const rows = result!.items as Array<Record<string, unknown>>
    if (result!.incomplete === true) gaps.push('GitHub marked an issue search incomplete')
    issues.push(...rows)
    if (rows.length < PER_PAGE) break
    if (page === MAX_SEARCH_PAGES)
      gaps.push('more coordinating issues were updated than one read lists')
  }
  const verdicts: IssueVerdict[] = []
  for (const issue of issues) {
    const number = Number(issue.number)
    const written: Array<{ at: string; body: string }> = []
    if (trusted(issue) && inPeriod(String(issue.created), from, to)) {
      written.push({ at: String(issue.created), body: String(issue.body) })
    }
    const endpoint = `repos/${repository}/issues/${number}/comments?since=${from}&per_page=${PER_PAGE}`
    const comments = await ghObjects(
      run,
      endpoint,
      '.[] | {created: .created_at, assoc: .author_association, body}',
    )
    if (comments.length === PER_PAGE)
      gaps.push(`issue #${number} has more comments than one read lists`)
    for (const comment of comments) {
      if (trusted(comment) && inPeriod(String(comment.created), from, to)) {
        written.push({ at: String(comment.created), body: String(comment.body) })
      }
    }
    const newest = written
      .filter((item) => verdictOf(item.body) !== undefined)
      .sort((a, b) => a.at.localeCompare(b.at))
      .at(-1)
    if (newest !== undefined) verdicts.push({ number, verdict: verdictOf(newest.body)! })
  }
  return { verdicts, gaps }
}
