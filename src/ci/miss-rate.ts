import { tracked, type Ledger } from './ledger.js'
import { failed } from './runs.js'
import type { ScanResult } from './scan.js'

/** One failed job of a default-branch or merge-queue run attempt, as the ledger recorded it. */
export interface PeriodFailure {
  runId: number
  runAttempt: number
  workflow: string
  job: string
  conclusion: string
  headSha: string
  completedAt: string
}

/**
 * Every failed job whose attempt completed in `[from, to)`, read from the ledger. The ledger keeps
 * a failure after it clears (a later green run or a merged fix changes nothing here), so the whole
 * period is counted, not only what still fails.
 */
export function failuresInPeriod(
  ledger: Ledger,
  repository: string,
  from: string,
  to: string,
): PeriodFailure[] {
  // The ledger keys a row by the repository's spelling, so one spelled two ways can hold a job twice.
  const seen = new Set<string>()
  return ledger.rows
    .filter(
      (row) =>
        row.repository.toLowerCase() === repository.toLowerCase() &&
        failed(row) &&
        tracked(ledger, repository, row.branch) &&
        row.completedAt >= from &&
        row.completedAt < to &&
        !seen.has(`${row.runId}\t${row.runAttempt}\t${row.job}`) &&
        seen.add(`${row.runId}\t${row.runAttempt}\t${row.job}`),
    )
    .map(({ runId, runAttempt, workflow, job, conclusion, headSha, completedAt }) => ({
      runId,
      runAttempt,
      workflow,
      job,
      conclusion,
      headSha,
      completedAt,
    }))
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt) || a.runId - b.runId)
}

/** Only retention and row eviction prevent a later scan from covering the period. */
export function ledgerGaps(
  ledger: Ledger,
  scan: ScanResult,
  from: string,
  now: Date,
  retentionDays: number,
): { temporaryGaps: string[]; permanentGaps: string[] } {
  const permanentGaps: string[] = []
  const temporaryGaps: string[] = []
  const evicted = ledger.evictedThrough?.[scan.repository.toLowerCase()]
  if (scan.held) {
    temporaryGaps.push(
      `the CI scan was held (${scan.remaining} core calls remain, under ${scan.floor})`,
    )
  }
  if (scan.deferred)
    temporaryGaps.push('the CI scan stopped at its job-read budget; unread runs remain')
  if (scan.truncated) temporaryGaps.push('older runs exist beyond the CI scan page cap')
  if (from < new Date(now.getTime() - retentionDays * 86_400_000).toISOString()) {
    permanentGaps.push(
      `the CI ledger keeps ${retentionDays} days and the period starts before them`,
    )
  }
  if (evicted !== undefined && evicted >= from) {
    permanentGaps.push(`the CI ledger dropped runs up to ${evicted} to stay within its row cap`)
  }
  return { temporaryGaps, permanentGaps }
}
