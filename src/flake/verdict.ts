import { ledgerGate, type Ledger } from '../ci/ledger.js'
import type { ScanResult } from '../ci/scan.js'
import { flakeStatus, type FlakeQuery, type FlakeStatus } from './status.js'

/** What `scanRepository` was given and returned. */
export interface ScannedLedger {
  scan: ScanResult
  ledger: Ledger
  now: Date
  retentionDays: number
  /** The scan had no `dir`, so the next one starts from nothing. */
  stateless: boolean
}

function incompleteReason(scanned: ScannedLedger): string | null {
  const { scan, ledger, now, retentionDays, stateless } = scanned
  const reason = scan.held
    ? `the scan was held (${scan.remaining} core calls remain, under ${scan.floor})`
    : scan.deferred
      ? 'the scan stopped at its job-read budget; unread runs remain'
      : scan.truncated
        ? 'older runs exist beyond the scan page cap'
        : ledgerGate(ledger, now, retentionDays)
  // Without a stateDir the next call starts from nothing, so it cannot finish what this one began.
  const hint = '; set stateDir in the config so the scan can resume and finish'
  return reason === null || !stateless ? reason : `${reason}${hint}`
}

/** The job to judge. Its repository is the scanned one: the ledger may hold old rows of others. */
export type FlakeJob = Omit<FlakeQuery, 'repository'>

/**
 * Whether one job's flake can be closed. A scan that was held, stopped early or cut off may have
 * missed the newest failure, so it never gives a closable answer.
 */
export function flakeVerdict(scanned: ScannedLedger, job: FlakeJob): FlakeStatus {
  const found = flakeStatus(scanned.ledger, { ...job, repository: scanned.scan.repository })
  const incomplete = incompleteReason(scanned)
  return incomplete === null ? found : { ...found, closable: false, incomplete }
}
