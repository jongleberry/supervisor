import { commitSha, count, FactsError, ghObjects, text } from '../policy/facts-gh.js'
import type { RunProcess } from '../state/process.js'

/** Runs per page, pages per source, and runs read in all: the history read is bounded. */
export const PER_PAGE = 50
export const MAX_PAGES = 3
export const MAX_RUNS = 150

export interface WorkflowRun {
  id: number
  headSha: string
  attempt: number
  startedAt: string
}

export interface JobResult {
  conclusion: string | null
  headSha: string
}

/** A stalled `gh` must not hang the read. */
const GH_TIMEOUT_MS = 120_000

/** `run_started_at` moves to the start of the latest attempt on a re-run; `created_at` never does. */
const RUNS_JQ =
  '.workflow_runs[] | {id, head_sha, run_attempt, event, repo: .head_repository.full_name, ' +
  'at: (.run_started_at // .created_at)}'

/** Only runs of the repository's own commits count: not a fork's `pull_request` run on a branch of the same name. */
const OWN_EVENTS = new Set(['push', 'merge_group'])

function sameRepository(name: unknown, repository: string): boolean {
  return typeof name === 'string' && name.toLowerCase() === repository.toLowerCase()
}

/** The default branch's name. */
export async function defaultBranch(run: RunProcess, repository: string): Promise<string> {
  // `--jq` prints a string unquoted, so this is plain text, not a JSON value.
  const endpoint = `repos/${repository}`
  const done = await run('gh', ['api', endpoint, '--jq', '.default_branch'], {
    timeoutMs: GH_TIMEOUT_MS,
  })
  if (done.code !== 0) {
    throw new FactsError(
      `gh api ${endpoint} exited ${done.code}: ${done.stderr.trim().slice(0, 200)}`,
    )
  }
  return text(done.stdout.trim(), 'default branch')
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
      const own = OWN_EVENTS.has(row.event as string) && sameRepository(row.repo, repository)
      if (!own) continue
      runs.push({
        id: count(row.id, 'run id'),
        headSha: commitSha(row.head_sha, 'run head SHA'),
        attempt: count(row.run_attempt, 'run attempt'),
        startedAt: text(row.at, 'run time'),
      })
    }
    more = rows.length === PER_PAGE
    if (!more) break
  }
  return { runs, more }
}

export interface NamedJob extends JobResult {
  name: string
}

/** Every job of a run attempt (`endpoint` is a `.../jobs` listing). */
export async function readJobs(run: RunProcess, endpoint: string): Promise<NamedJob[]> {
  const jq = '.jobs[] | {name, conclusion, head_sha}'
  const rows = await ghObjects(run, `${endpoint}?per_page=100`, jq, true)
  return rows.map((row) => ({
    name: text(row.name, 'job name'),
    conclusion: typeof row.conclusion === 'string' ? row.conclusion : null,
    headSha: commitSha(row.head_sha, 'job head SHA'),
  }))
}

/** One job of a run attempt (`endpoint` is a `.../jobs` listing), or undefined when it did not run. */
export async function readJob(
  run: RunProcess,
  endpoint: string,
  job: string,
): Promise<JobResult | undefined> {
  const jq = `.jobs[] | select(.name == ${JSON.stringify(job)}) | {conclusion, head_sha}`
  // A run can hold more jobs than one page; the job may be on a later page.
  const [found] = await ghObjects(run, `${endpoint}?per_page=100`, jq, true)
  if (!found) return undefined
  const conclusion = found.conclusion
  return {
    conclusion: typeof conclusion === 'string' ? conclusion : null,
    headSha: commitSha(found.head_sha, 'job head SHA'),
  }
}
