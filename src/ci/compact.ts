import type { Ledger, LedgerRow } from './ledger.js'

/** The `job` of a row that stands for every job of a successful run attempt. */
export const ALL_JOBS = '*'

const attemptOf = (row: LedgerRow) => `${row.repository}\t${row.runId}\t${row.runAttempt}`

/**
 * Drop each successful job row of an attempt that also has an all-jobs row: the relay writes one
 * row per job, and the scan later records the whole attempt as green, so the job rows add only
 * size. The all-jobs row takes the earliest time of the rows it replaces, so folding never dates a
 * job later than its own row did, and adds no green run toward closing a flake that failed after it.
 * A job the relay missed had no row to fold: it is dated by the all-jobs row, as before, which can
 * be later than it passed. Rows with any other conclusion stay.
 */
export function compactGreen(ledger: Ledger): void {
  const whole = new Map<string, LedgerRow>()
  for (const row of ledger.rows) if (row.job === ALL_JOBS) whole.set(attemptOf(row), row)
  ledger.rows = ledger.rows.filter((row) => {
    if (row.job === ALL_JOBS || row.conclusion !== 'success') return true
    const all = whole.get(attemptOf(row))
    if (all === undefined) return true
    if (row.completedAt < all.completedAt) all.completedAt = row.completedAt
    return false
  })
}
