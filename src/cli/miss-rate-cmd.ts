import { missRateReport, type MissRateReport } from '../ci/miss-rate-report.js'
import { scanRepository } from '../ci/scan.js'
import { ciSettings, heldNote } from './ci-cmd.js'
import type { CliIo } from './run.js'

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

/** `supervisor ci miss-rate`: scan the repository, then report the period. */
export async function missRate(
  io: CliIo,
  repository: string,
  period: { start: string; end: string },
  json: boolean,
): Promise<void> {
  const { dir, retentionDays, rateLimitFloor } = await ciSettings(io)
  const now = io.now()
  const run = io.runProcess
  const scanned = await scanRepository({
    dir,
    repository,
    run,
    now,
    retentionDays,
    floor: rateLimitFloor,
  })
  if (scanned.scan.held) io.stderr(`supervisor ci miss-rate: ${heldNote(scanned.scan)}`)
  const report = await missRateReport(run, { ...scanned, ...period, now, retentionDays })
  io.stdout(json ? `${JSON.stringify(report)}\n` : describe(report))
}
