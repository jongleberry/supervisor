import { parseArgs } from 'node:util'
import { ingestEvents, IngestError } from '../ci/ingest.js'
import { LedgerError } from '../ci/ledger.js'
import { isCalendarDate } from '../state/miss-rate-guard.js'
import { scanRepository, type ScanResult } from '../ci/scan.js'
import { ConfigError, loadConfig, requireStateDir } from '../config/load.js'
import { FactsError, REPOSITORY } from '../policy/facts-gh.js'
import { FLAG, TEXT } from '../state/context.js'
import { CI_HELP } from './ci-help.js'
import { missRate } from './miss-rate-cmd.js'
import type { CliIo } from './run.js'

const FLOOR = /^\d{1,9}$/

class CiUsage extends Error {}

export const heldNote = (scan: ScanResult): string =>
  `${scan.repository}: scan held, ${scan.remaining} core calls remain, under the floor of ` +
  `${scan.floor}; the next sweep scans it\n`

/** Settings a command reads from the config: where the ledger lives, and the two CI limits. */
export async function ciSettings(io: CliIo) {
  const loaded = await loadConfig(io.env, process.cwd())
  return { loaded, dir: requireStateDir(loaded), ...loaded.config.ci }
}

function describe(scan: ScanResult): string {
  if (scan.held) return heldNote(scan)
  const more = [scan.truncated ? 'older runs exist beyond the page cap' : '']
  if (scan.deferred) more.push('job-read budget used up: the next scan carries on')
  return (
    `${scan.repository}: ${scan.runsListed} runs listed, ${scan.greenFromListing} recorded green ` +
    `from the listing, ${scan.jobReads} job reads, ${scan.rowsAdded} rows added` +
    `${more
      .filter(Boolean)
      .map((note) => `; ${note}`)
      .join('')}\n`
  )
}

async function run(subcommand: string | undefined, args: string[], io: CliIo): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { floor: TEXT, json: FLAG, start: TEXT, end: TEXT },
  })
  const json = values.json === true
  if (subcommand === 'ingest') {
    if (positionals.length > 0 || values.floor !== undefined || values.start || values.end) {
      throw new CiUsage('ingest takes no arguments')
    }
    const { dir, loaded, retentionDays } = await ciSettings(io)
    const done = await ingestEvents({
      dir,
      env: io.env,
      owners: loaded.config.scopes.map((scope) => scope.owner),
      now: io.now,
      retentionDays,
      fetch: io.fetch,
      sleep: io.sleep,
      timeoutSignal: io.timeoutSignal,
    })
    const gap = done.gap ? '; the relay history was cut off: run "supervisor ci scan"' : ''
    io.stdout(
      json
        ? `${JSON.stringify(done)}\n`
        : `${done.events} events, ${done.rowsAdded} rows added, ${done.skipped} skipped${gap}\n`,
    )
    return
  }
  const [repository, ...extra] = positionals
  if (repository === undefined || extra.length > 0 || !REPOSITORY.test(repository)) {
    throw new CiUsage('expected <owner>/<repo>')
  }
  const { start, end } = values
  if (subcommand === 'miss-rate') {
    if (!isCalendarDate(start) || !isCalendarDate(end) || start! > end! || values.floor) {
      throw new CiUsage(
        'miss-rate needs --start and --end as UTC days (YYYY-MM-DD), start first, and no --floor',
      )
    }
    await missRate(io, repository, { start: start!, end: end! }, json)
    return
  }
  if (start !== undefined || end !== undefined) {
    throw new CiUsage('--start and --end belong to miss-rate')
  }
  if (values.floor !== undefined && !FLOOR.test(values.floor)) {
    throw new CiUsage(`--floor '${values.floor}' must be a count`)
  }
  const { dir, retentionDays, rateLimitFloor } = await ciSettings(io)
  const { scan } = await scanRepository({
    dir,
    repository,
    run: io.runProcess,
    now: io.now(),
    retentionDays,
    floor: values.floor === undefined ? rateLimitFloor : Number(values.floor),
  })
  io.stdout(json ? `${JSON.stringify(scan)}\n` : describe(scan))
}

export async function runCiCommand(args: string[], io: CliIo): Promise<number> {
  const [subcommand, ...rest] = args
  if (subcommand === '--help' || subcommand === '-h' || rest.includes('--help')) {
    io.stdout(CI_HELP)
    return 0
  }
  if (subcommand !== 'ingest' && subcommand !== 'scan' && subcommand !== 'miss-rate') {
    io.stderr(`Unknown ci subcommand: ${subcommand ?? '(none)'}\n${CI_HELP}`)
    return 2
  }
  try {
    await run(subcommand, rest, io)
    return 0
  } catch (error) {
    const message = `supervisor ci ${subcommand}: ${(error as Error).message}\n`
    if ([FactsError, ConfigError, IngestError, LedgerError].some((type) => error instanceof type)) {
      io.stderr(message)
      return 1
    }
    if (error instanceof CiUsage || (error as { code?: string }).code?.startsWith('ERR_PARSE')) {
      io.stderr(`${message}${CI_HELP}`)
      return 2
    }
    throw error
  }
}
