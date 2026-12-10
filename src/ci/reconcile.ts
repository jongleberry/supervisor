import type { Ledger } from './ledger.js'
import type { ListedRun } from './rest.js'

/**
 * Drop the rows of runs that are not eligible runs of the repository. `ci ingest` keeps the jobs
 * of any run whose head branch is a tracked name, so a fork pull request from a branch named
 * `main` is stored as default-branch history, while the run listing leaves such a run out (it
 * checks the event and the head repository). The listing is the authority within its own window:
 * a row of this repository whose run id is at or above the oldest listed run (ids rise with
 * creation time, so everything newer is inside the listing) but is not a listed run is dropped.
 * Rows that completed at or after `settledBefore` are kept: their run may still be going, and
 * the listing holds completed runs only. A dropped run that is eligible after all comes back when
 * a scan lists it as completed. Uses the listing the scan already read: no extra REST calls.
 * Returns the number of rows dropped.
 */
export function dropIneligible(
  ledger: Ledger,
  repository: string,
  listed: ListedRun[],
  settledBefore: string,
): number {
  if (listed.length === 0) return 0
  const eligible = new Set(listed.map((item) => item.id))
  const lowest = Math.min(...eligible)
  const before = ledger.rows.length
  ledger.rows = ledger.rows.filter(
    (row) =>
      row.repository !== repository ||
      row.runId < lowest ||
      eligible.has(row.runId) ||
      row.completedAt >= settledBefore,
  )
  return before - ledger.rows.length
}
