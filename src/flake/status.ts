import type { Ledger, LedgerRow } from '../ci/ledger.js'
import { failed, jobRow, retriedFailure, workflowRuns, type LedgerRun } from '../ci/runs.js'

export interface FlakeQuery {
  repository: string
  workflow: string
  job: string
  /** Green runs since the last occurrence at which the flake issue may close. */
  threshold: number
  /** Run ids the caller found to coincide with a provider outage; they are left out entirely. */
  exclude: number[]
}

export type OccurrenceKind = 'failure' | 'pass-on-retry'

export interface Occurrence {
  runId: number
  /** When this job's own failing attempt completed, not when a sibling job of the run did. */
  at: string
  kind: OccurrenceKind
  /** The commit the failing attempt ran, so a caller can tell whether it tested a fix. */
  headSha: string
}

export interface FlakeStatus {
  repository: string
  workflow: string
  job: string
  /** The newest occurrence of either kind, or null when none is in the runs read. */
  lastFailure: Occurrence | null
  /** `lastFailure.at`, or null: compare it with a fix PR's merge time. */
  lastFailureAt: string | null
  greenRunsSince: number
  threshold: number
  closable: boolean
  /** Every pass-on-retry in the runs read, newest first. */
  passOnRetry: Occurrence[]
  /** The excluded run ids that were in the runs read. */
  excluded: number[]
  runsRead: number
  /** True when older runs exist than the last scan's page cap let it read: the window is a lower bound. */
  truncated: boolean
  /** Why this answer may be missing newer runs, so `closable` is withheld; null when complete. */
  incomplete: string | null
}

type Outcome =
  | { kind: 'none' }
  | { kind: 'green'; at: string }
  | { kind: OccurrenceKind; row: LedgerRow }

/** How one run counts toward the job: a green run, an occurrence (with its row), or nothing. */
function classify(run: LedgerRun, job: string): Outcome {
  const latest = jobRow(run, job)
  if (latest !== undefined && failed(latest)) return { kind: 'failure', row: latest }
  if (latest?.conclusion !== 'success') return { kind: 'none' }
  // A pass after an earlier failed attempt of the same commit passed on retry.
  const earlier = retriedFailure(run, job, latest.headSha)
  if (earlier !== undefined) return { kind: 'pass-on-retry', row: earlier }
  // The pass is dated by this job's own row, else by the attempt's all-jobs row, which carries the
  // earliest time of the job rows folded into it (see compact.ts).
  return { kind: 'green', at: latest.completedAt }
}

/** Runs of the workflow, split into those counted and the ids the caller excluded. */
export function countedRuns(ledger: Ledger, query: Omit<FlakeQuery, 'job' | 'threshold'>) {
  const runs = workflowRuns(ledger, query.repository, query.workflow)
  const skip = new Set(query.exclude)
  return {
    excluded: runs.filter((item) => skip.has(item.runId)).map((item) => item.runId),
    counted: runs.filter((item) => !skip.has(item.runId)),
    truncated: ledger.scans[query.repository]?.truncated ?? false,
  }
}

/** Flake status of one job, read from the ledger; run `supervisor ci scan` first to fill it. */
export function flakeStatus(ledger: Ledger, query: FlakeQuery): FlakeStatus {
  const { excluded, counted, truncated } = countedRuns(ledger, query)
  const greens: string[] = []
  const occurrences: Occurrence[] = []
  for (const item of counted) {
    const outcome = classify(item, query.job)
    if (outcome.kind === 'green') greens.push(outcome.at)
    if ('row' in outcome) {
      const { row } = outcome
      occurrences.push({
        runId: item.runId,
        at: row.completedAt,
        kind: outcome.kind,
        headSha: row.headSha,
      })
    }
  }
  // A run that passed on retry is listed by its retry's time, so the newest failure is picked by
  // the failure's own time, and only greens after it count.
  occurrences.sort((a, b) => b.at.localeCompare(a.at))
  const lastFailure = occurrences[0] ?? null
  const passOnRetry = occurrences.filter((item) => item.kind === 'pass-on-retry')
  const greenRunsSince = greens.filter((at) => lastFailure === null || at > lastFailure.at).length
  return {
    repository: query.repository,
    workflow: query.workflow,
    job: query.job,
    lastFailure,
    lastFailureAt: lastFailure?.at ?? null,
    greenRunsSince,
    threshold: query.threshold,
    closable: greenRunsSince >= query.threshold,
    passOnRetry,
    excluded,
    runsRead: counted.length,
    truncated,
    incomplete: null,
  }
}
