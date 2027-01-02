import { isPeriod, nextDay } from '../lib/calendar.js'
import type { RunProcess } from '../lib/process.js'
import type { Ledger } from './ledger.js'
import { failuresInPeriod, ledgerGaps, type PeriodFailure } from './miss-rate.js'
import type { ScanResult } from './scan.js'
import { readVerdicts, type IssueVerdict } from './verdicts.js'

export interface MissRateReport {
  repository: string
  start: string
  end: string
  /** False when the failures or verdicts may be incomplete. */
  covered: boolean
  uncoverable: boolean
  permanentGaps: string[]
  gaps: string[]
  failures: PeriodFailure[]
  verdicts: { missed: number; notMissed: number; unknown: number; issues: IssueVerdict[] }
}

/** One reporting period, and what `scanRepository` was given and returned. */
export interface MissRateRequest {
  scan: ScanResult
  ledger: Ledger
  /** The first and the last UTC day, as `YYYY-MM-DD`. */
  start: string
  end: string
  now: Date
  retentionDays: number
}

/**
 * Collect one saved reporting period: every failed default-branch or merge-queue job that
 * completed in it, and every `Test-plan verdict:` written in it, wherever the coordinating issue
 * stands now. A failure that has since cleared and an issue that has since closed still count.
 */
export async function missRateReport(
  run: RunProcess,
  { scan, ledger, start, end, now, retentionDays }: MissRateRequest,
): Promise<MissRateReport> {
  if (!isPeriod(start, end)) {
    throw new Error(`${start}..${end} is not a period of UTC days (YYYY-MM-DD), start first`)
  }
  const { repository } = scan
  const from = `${start}T00:00:00Z`
  const to = `${nextDay(end)}T00:00:00Z`
  const failures = failuresInPeriod(ledger, repository, from, to)
  const read = await readVerdicts(run, repository, from, to)
  const { temporaryGaps, permanentGaps } = ledgerGaps(ledger, scan, from, now, retentionDays)
  const gaps = [...temporaryGaps, ...permanentGaps, ...read.gaps]
  const count = (verdict: IssueVerdict['verdict']) =>
    read.verdicts.filter((item) => item.verdict === verdict).length
  return {
    repository,
    start,
    end,
    covered: gaps.length === 0,
    uncoverable: permanentGaps.length > 0,
    permanentGaps,
    gaps,
    failures,
    verdicts: {
      missed: count('missed'),
      notMissed: count('not missed'),
      unknown: count('unknown'),
      issues: read.verdicts,
    },
  }
}
