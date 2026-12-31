import { commitSha, count, FactsError, ghObjects, text } from '../policy/facts-gh.js'
import type { RunProcess } from '../state/process.js'

export const PER_PAGE = 100
// GitHub can return 502 for a large run attempt at 100 jobs per page.
const JOBS_PER_PAGE = 50
/** Pages per listing: a scan reads at most this many calls for each of the two run sources. */
export const MAX_PAGES = 10

/** A stalled `gh` must not hang the read. */
const GH_TIMEOUT_MS = 120_000

export interface ListedRun {
  id: number
  headSha: string
  attempt: number
  conclusion: string
  branch: string
  workflow: string
  /** The workflow file's name, such as `ci.yml`. */
  file: string
  createdAt: string
  updatedAt: string
}

export interface ListedJob {
  name: string
  conclusion: string
  headSha: string
  completedAt: string
}

const RUNS_JQ =
  '.workflow_runs[] | {id, head_sha, run_attempt, event, conclusion, branch: .head_branch, ' +
  'name, path, repo: .head_repository.full_name, created: .created_at, updated: .updated_at}'

/**
 * A run on the default branch is counted whatever started it (push, merge queue, manual
 * `workflow_dispatch`, schedule), so only pull request runs are left out, with runs whose head is
 * another repository's: a fork's run on a branch of the same name. A manual run may have built
 * another ref named in its inputs, which the API does not show, so it can be counted wrongly.
 */
const isPullRequest = (event: unknown) => String(event).startsWith('pull_request')

async function gh(run: RunProcess, args: string[]): Promise<string> {
  const done = await run('gh', args, { timeoutMs: GH_TIMEOUT_MS })
  if (done.code !== 0) {
    const detail = done.stderr.trim().slice(0, 200)
    throw new FactsError(`gh ${args.join(' ')} exited ${done.code}: ${detail}`)
  }
  return done.stdout.trim()
}

/** Core REST calls left in the hour. `gh api rate_limit` does not count against the quota. */
export async function coreRemaining(run: RunProcess): Promise<number> {
  const out = await gh(run, ['api', 'rate_limit', '--jq', '.resources.core.remaining'])
  const remaining = Number(out)
  if (!Number.isSafeInteger(remaining)) throw new FactsError('gh api rate_limit printed no count')
  return remaining
}

/** The default branch's name. `--jq` prints a string unquoted, so this is plain text. */
export async function defaultBranch(run: RunProcess, repository: string): Promise<string> {
  const out = await gh(run, ['api', `repos/${repository}`, '--jq', '.default_branch'])
  return text(out, 'default branch')
}

/**
 * Completed runs created at or after `since`, for one filter (`branch=<name>` or
 * `event=merge_group`), newest first, over at most `MAX_PAGES` pages. `more` is true when the last
 * page was full, so older runs may exist.
 */
export async function listRuns(
  run: RunProcess,
  repository: string,
  filter: string,
  since: string,
): Promise<{ runs: ListedRun[]; more: boolean; pages: number }> {
  const runs: ListedRun[] = []
  let more = false
  let pages = 0
  for (let page = 1; page <= MAX_PAGES; page++) {
    pages = page
    const endpoint =
      `repos/${repository}/actions/runs?${filter}&status=completed` +
      `&created=${encodeURIComponent(`>=${since}`)}&per_page=${PER_PAGE}&page=${page}`
    const rows = await ghObjects(run, endpoint, RUNS_JQ)
    for (const row of rows) {
      const name = String(row.repo).toLowerCase()
      if (isPullRequest(row.event) || name !== repository.toLowerCase()) continue
      runs.push({
        id: count(row.id, 'run id'),
        headSha: commitSha(row.head_sha, 'run head SHA'),
        attempt: count(row.run_attempt, 'run attempt'),
        conclusion: String(row.conclusion),
        branch: text(row.branch, 'run branch'),
        workflow: text(row.name, 'workflow name'),
        file: text(row.path, 'workflow path').split('@', 1)[0]!.split('/').pop()!,
        createdAt: text(row.created, 'run creation time'),
        updatedAt: text(row.updated, 'run update time'),
      })
    }
    more = rows.length === PER_PAGE
    if (!more) break
  }
  return { runs, more, pages }
}

/** Every completed job of one run attempt. */
export async function readAttemptJobs(
  run: RunProcess,
  repository: string,
  runId: number,
  attempt: number,
): Promise<{ jobs: ListedJob[]; pages: number }> {
  const endpoint = `repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=${JOBS_PER_PAGE}`
  const jq = '.jobs[] | {name, conclusion, head_sha, completed: .completed_at}'
  const rows = await ghObjects(run, endpoint, jq, true)
  // Count pages before filtering out incomplete jobs.
  const pages = Math.max(1, Math.ceil(rows.length / JOBS_PER_PAGE))
  const jobs = rows
    .filter((row) => typeof row.conclusion === 'string' && typeof row.completed === 'string')
    .map((row) => ({
      name: text(row.name, 'job name'),
      conclusion: row.conclusion as string,
      headSha: commitSha(row.head_sha, 'job head SHA'),
      completedAt: row.completed as string,
    }))
  return { jobs, pages }
}
