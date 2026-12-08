import { ALL_JOBS, tracked, type Ledger, type LedgerRow } from './ledger.js'

/** One workflow run as the ledger knows it: its rows, grouped by attempt. */
export interface LedgerRun {
  runId: number
  /** The highest attempt with a row. */
  latest: number
  /** Completion time of the latest attempt's newest row. */
  at: string
  attempts: Map<number, LedgerRow[]>
}

/** The workflow name a `--workflow` file name stands for: the scan's mapping, else the bare name. */
function workflowMatcher(ledger: Ledger, repository: string, workflow: string) {
  const mapped = ledger.scans[repository]?.workflows[workflow]
  const bare = workflow.replace(/\.ya?ml$/, '').toLowerCase()
  return (name: string) =>
    mapped === undefined ? name.toLowerCase() === bare || name === workflow : name === mapped
}

/** Default-branch and merge-queue runs of one workflow, newest first. */
export function workflowRuns(ledger: Ledger, repository: string, workflow: string): LedgerRun[] {
  const matches = workflowMatcher(ledger, repository, workflow)
  const byId = new Map<number, LedgerRun>()
  for (const row of ledger.rows) {
    if (row.repository !== repository || !matches(row.workflow)) continue
    if (!tracked(ledger, repository, row.branch)) continue
    const run = byId.get(row.runId) ?? {
      runId: row.runId,
      latest: row.runAttempt,
      at: row.completedAt,
      attempts: new Map(),
    }
    byId.set(row.runId, run)
    run.attempts.set(row.runAttempt, [...(run.attempts.get(row.runAttempt) ?? []), row])
  }
  for (const run of byId.values()) {
    run.latest = Math.max(...run.attempts.keys())
    run.at = run.attempts
      .get(run.latest)!
      .map((row) => row.completedAt)
      .sort()
      .at(-1)!
  }
  return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at))
}

/**
 * One job's row in a run's latest attempt, else the attempt's all-green row, else the job's row
 * from the newest earlier attempt: a re-run of other jobs carries this job's result over, so a
 * failure it did not re-run still stands.
 */
export function jobRow(run: LedgerRun, job: string): LedgerRow | undefined {
  const rows = run.attempts.get(run.latest)!
  const own = rows.find((row) => row.job === job) ?? rows.find((row) => row.job === ALL_JOBS)
  if (own !== undefined) return own
  const earlier = [...run.attempts].filter(([attempt]) => attempt < run.latest)
  for (const [, older] of earlier.sort(([x], [y]) => y - x)) {
    const carried = older.find((row) => row.job === job)
    if (carried !== undefined) return carried
  }
  return undefined
}

const FAILED = new Set(['failure', 'timed_out'])

/** The failed attempt of `job` on `headSha` that the run's latest attempt passed on retry: the highest such attempt. */
export function retriedFailure(
  run: LedgerRun,
  job: string,
  headSha: string,
): LedgerRow | undefined {
  const earlier = [...run.attempts]
    .filter(([attempt]) => attempt < run.latest)
    .sort(([a], [b]) => b - a)
  for (const [, rows] of earlier) {
    const row = rows.find((candidate) => candidate.job === job)
    if (row !== undefined && failed(row) && row.headSha === headSha) return row
  }
  return undefined
}

export const failed = (row: LedgerRow): boolean => FAILED.has(row.conclusion)
