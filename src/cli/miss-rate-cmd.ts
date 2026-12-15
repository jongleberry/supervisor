import { failuresInPeriod, ledgerGaps, type PeriodFailure } from '../ci/miss-rate.js'
import { scanRepository } from '../ci/scan.js'
import { readVerdicts, type IssueVerdict } from '../ci/verdicts.js'
import { nextDay } from '../state/miss-rate-guard.js'
import { ciSettings, heldNote } from './ci-cmd.js'
import type { CliIo } from './run.js'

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

function coverageStatus(report: MissRateReport): string {
  if (report.covered) return 'covered'
  return report.uncoverable ? 'NOT covered (uncoverable)' : 'NOT covered; keep the cursor pending'
}

function describe(report: MissRateReport): string {
  const { verdicts } = report
  const lines = [
    `${report.repository} ${report.start}..${report.end} (UTC days): ` +
      `${coverageStatus(report)}`,
    ...report.gaps.map(
      (gap) => `${report.permanentGaps.includes(gap) ? 'permanent gap' : 'gap'}: ${gap}`,
    ),
    `failed jobs: ${report.failures.length}`,
    ...report.failures.map(
      (item) =>
        `  ${item.completedAt} run ${item.runId} #${item.runAttempt} ${item.workflow} / ${item.job}`,
    ),
    `verdicts: ${verdicts.missed} missed, ${verdicts.notMissed} not missed, ${verdicts.unknown} unknown`,
    ...verdicts.issues.map((item) => `  #${item.number} ${item.verdict}`),
  ]
  return `${lines.join('\n')}\n`
}

/**
 * Collect one saved reporting period: every failed default-branch or merge-queue job that
 * completed in it, and every `Test-plan verdict:` written in it, wherever the coordinating issue
 * stands now. A failure that has since cleared and an issue that has since closed still count.
 */
export async function missRate(
  io: CliIo,
  repository: string,
  period: { start: string; end: string },
  json: boolean,
): Promise<void> {
  const { dir, retentionDays, rateLimitFloor } = await ciSettings(io)
  const now = io.now()
  const { scan, ledger } = await scanRepository({
    dir,
    repository,
    run: io.runProcess,
    now,
    retentionDays,
    floor: rateLimitFloor,
  })
  if (scan.held) io.stderr(`supervisor ci miss-rate: ${heldNote(scan)}`)
  const from = `${period.start}T00:00:00Z`
  const to = `${nextDay(period.end)}T00:00:00Z`
  const failures = failuresInPeriod(ledger, repository, from, to)
  const read = await readVerdicts(io.runProcess, repository, from, to)
  const { temporaryGaps, permanentGaps } = ledgerGaps(ledger, scan, from, now, retentionDays)
  const gaps = [...temporaryGaps, ...permanentGaps, ...read.gaps]
  const count = (verdict: IssueVerdict['verdict']) =>
    read.verdicts.filter((item) => item.verdict === verdict).length
  const report: MissRateReport = {
    repository,
    ...period,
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
  io.stdout(json ? `${JSON.stringify(report)}\n` : describe(report))
}
