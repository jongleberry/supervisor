import { commitSha, count, ghApi, ghObjects, text } from '../policy/facts-gh.js'
import type { RunProcess } from '../state/process.js'

/** Runs per page, pages per source, and runs read in all: the history read is bounded. */
export const PER_PAGE = 50
export const MAX_PAGES = 3
export const MAX_RUNS = 150

export interface WorkflowRun {
  id: number
  headSha: string
  attempt: number
  createdAt: string
}

export interface JobResult {
  conclusion: string | null
  headSha: string
}

const RUNS_JQ = '.workflow_runs[] | {id, head_sha, run_attempt, status, created_at}'

/** The default branch's name. */
export async function defaultBranch(run: RunProcess, repository: string): Promise<string> {
  const [name] = await ghApi(run, `repos/${repository}`, '.default_branch')
  return text(name, 'default branch')
}

/**
 * Completed runs of one workflow for one filter (`branch=<name>` or `event=merge_group`), newest
 * first, over at most `MAX_PAGES` pages. `more` is true when the last page read was full, so
 * older runs may exist.
 */
export async function listRuns(
  run: RunProcess,
  repository: string,
  workflow: string,
  filter: string,
): Promise<{ runs: WorkflowRun[]; more: boolean }> {
  const runs: WorkflowRun[] = []
  let more = false
  for (let page = 1; page <= MAX_PAGES; page++) {
    const endpoint =
      `repos/${repository}/actions/workflows/${workflow}/runs` +
      `?${filter}&status=completed&per_page=${PER_PAGE}&page=${page}`
    const rows = await ghObjects(run, endpoint, RUNS_JQ)
    for (const row of rows) {
      runs.push({
        id: count(row.id, 'run id'),
        headSha: commitSha(row.head_sha, 'run head SHA'),
        attempt: count(row.run_attempt, 'run attempt'),
        createdAt: text(row.created_at, 'run time'),
      })
    }
    more = rows.length === PER_PAGE
    if (!more) break
  }
  return { runs, more }
}

/** One job of a run attempt (`endpoint` is a `.../jobs` listing), or undefined when it did not run. */
export async function readJob(
  run: RunProcess,
  endpoint: string,
  job: string,
): Promise<JobResult | undefined> {
  const jq = `.jobs[] | select(.name == ${JSON.stringify(job)}) | {conclusion, head_sha}`
  const [found] = await ghObjects(run, `${endpoint}?per_page=100`, jq)
  if (!found) return undefined
  const conclusion = found.conclusion
  return {
    conclusion: typeof conclusion === 'string' ? conclusion : null,
    headSha: commitSha(found.head_sha, 'job head SHA'),
  }
}
