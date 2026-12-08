import type { Ledger, LedgerRow } from '../ci/ledger.js'
import { failed, jobRow, workflowRuns, type LedgerRun } from '../ci/runs.js'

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

type Outcome = { kind: 'green' | 'none' } | { kind: OccurrenceKind; row: LedgerRow }

/** How one run counts toward the job: a green run, an occurrence (with its row), or nothing. */
function classify(run: LedgerRun, job: string): Outcome {
  const latest = jobRow(run, job)
  if (latest !== undefined && failed(latest)) return { kind: 'failure', row: latest }
  if (latest?.conclusion !== 'success') return { kind: 'none' }
  // A pass after an earlier failed attempt of the same commit passed on retry.
  for (const [attempt, rows] of run.attempts) {
    if (attempt >= run.latest) continue
    const earlier = rows.find((row) => row.job === job)
    if (earlier !== undefined && failed(earlier) && earlier.headSha === latest.headSha) {
      return { kind: 'pass-on-retry', row: earlier }
    }
  }
  return { kind: 'green' }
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
  const passOnRetry: Occurrence[] = []
  let lastFailure: Occurrence | null = null
  let greenRunsSince = 0
  for (const item of counted) {
    const outcome = classify(item, query.job)
    if (outcome.kind === 'green' && lastFailure === null) greenRunsSince++
    if ('row' in outcome) {
      const { row } = outcome
      const occurrence = {
        runId: item.runId,
        at: row.completedAt,
        kind: outcome.kind,
        headSha: row.headSha,
      }
      lastFailure ??= occurrence
      if (outcome.kind === 'pass-on-retry') passOnRetry.push(occurrence)
    }
  }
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
