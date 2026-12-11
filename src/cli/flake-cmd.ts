import { parseArgs } from 'node:util'
import { LedgerError, ledgerGate, type Ledger } from '../ci/ledger.js'
import { scanRepository, type ScanResult } from '../ci/scan.js'
import {
  DEFAULT_CI_RATE_LIMIT_FLOOR,
  DEFAULT_CI_RETENTION_DAYS,
  DEFAULT_FLAKE_CLOSE_AFTER,
} from '../config/defaults.js'
import { ConfigError, loadConfig } from '../config/load.js'
import { discoverRetries, type RetryDiscovery } from '../flake/discover.js'
import { flakeStatus, type FlakeStatus } from '../flake/status.js'
import { FactsError, REPOSITORY } from '../policy/facts-gh.js'
import { FLAG, TEXT, TEXTS } from '../state/context.js'
import { heldNote } from './ci-cmd.js'
import { FLAKE_HELP } from './flake-help.js'
import type { CliIo } from './run.js'

const WORKFLOW = /^[\w.-]+\.ya?ml$/
const RUN_ID = /^[1-9]\d{0,14}$/
const COUNT = /^[1-9]\d{0,2}$/

class FlakeUsage extends Error {}

/**
 * The config's flake and CI settings. An unnamed config that is absent falls back to the
 * defaults; a named file that is missing, unreadable or invalid is an error. Without a `stateDir`
 * the ledger is kept in memory for the one call (`dir` is undefined).
 */
async function settings(io: CliIo) {
  try {
    const { config } = await loadConfig(io.env, process.cwd())
    return { dir: config.stateDir, ...config.ci, closeAfter: config.flake.closeAfterGreenRuns }
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause
    if (io.env.SUPERVISOR_CONFIG || cause?.code !== 'ENOENT') throw error
    return {
      dir: undefined,
      retentionDays: DEFAULT_CI_RETENTION_DAYS,
      rateLimitFloor: DEFAULT_CI_RATE_LIMIT_FLOOR,
      closeAfter: DEFAULT_FLAKE_CLOSE_AFTER,
    }
  }
}

/** The `--close-after` flag as a count, or undefined when absent. */
function closeAfter(flag: string | undefined): number | undefined {
  if (flag === undefined) return undefined
  if (!COUNT.test(flag)) {
    throw new FlakeUsage(`--close-after '${flag}' must be a positive integer`)
  }
  return Number(flag)
}

const readNote = (status: { runsRead: number; truncated: boolean; excluded: number[] }) =>
  [
    `excluded runs: ${status.excluded.length === 0 ? 'none' : status.excluded.join(', ')}`,
    `runs read: ${status.runsRead}${status.truncated ? ' (older runs exist beyond the cap)' : ''}`,
  ].join('\n')

function incompleteReason(
  scan: ScanResult,
  ledger: Ledger,
  now: Date,
  retentionDays: number,
  stateless: boolean,
): string | null {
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

function describe(status: FlakeStatus): string {
  const last = status.lastFailure
  const verdict = status.closable ? 'closable' : 'not closable'
  const retries = status.passOnRetry.map((item) => `\n  ${item.at} run ${item.runId}`).join('')
  const lines = [
    `${status.repository} ${status.workflow} job "${status.job}": ${verdict} ` +
      `(${status.greenRunsSince} green runs since the last occurrence, threshold ${status.threshold})`,
    last === null
      ? 'last failure: none in the runs read'
      : `last failure: ${last.at} run ${last.runId} (${last.kind})`,
    `pass-on-retry: ${status.passOnRetry.length}${retries}`,
    readNote(status),
    ...(status.incomplete === null ? [] : [`incomplete: ${status.incomplete}; not closable`]),
  ]
  return `${lines.join('\n')}\n`
}

function describeRetries(found: RetryDiscovery): string {
  const jobs = found.jobs.map(({ job, passOnRetry }) => {
    const runs = passOnRetry.map((item) => `\n  ${item.at} run ${item.runId}`).join('')
    return `job "${job}": ${passOnRetry.length} pass-on-retry${runs}`
  })
  const head = `${found.repository} ${found.workflow}: ${found.jobs.length} jobs passed on retry`
  return `${[head, ...jobs, readNote(found)].join('\n')}\n`
}

async function runStatus(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(FLAKE_HELP)
    return 0
  }
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        workflow: TEXT,
        job: TEXT,
        'exclude-run': TEXTS,
        'close-after': TEXT,
        json: FLAG,
      },
    })
    const [repository, ...extra] = positionals
    if (repository === undefined || extra.length > 0 || !REPOSITORY.test(repository)) {
      throw new FlakeUsage('expected <owner>/<repo>')
    }
    const { workflow, job } = values
    if (workflow === undefined || !WORKFLOW.test(workflow)) {
      throw new FlakeUsage('--workflow must be a workflow file name such as ci.yml')
    }
    if (job === '') throw new FlakeUsage('--job must not be empty')
    if (job === undefined && values['close-after'] !== undefined) {
      throw new FlakeUsage('--close-after needs --job: discovery says nothing about closing')
    }
    const exclude = (values['exclude-run'] ?? []).map((id) => {
      if (!RUN_ID.test(id)) throw new FlakeUsage(`--exclude-run '${id}' must be a run id`)
      return Number(id)
    })
    const json = values.json === true
    const flagged = closeAfter(values['close-after'])
    const config = await settings(io)
    const limit = flagged ?? config.closeAfter
    // The scan fills what the relay missed; a held scan leaves the ledger as it is.
    const { scan, ledger } = await scanRepository({
      dir: config.dir,
      repository,
      run: io.runProcess,
      now: io.now(),
      retentionDays: config.retentionDays,
      floor: config.rateLimitFloor,
    })
    if (scan.held) io.stderr(`supervisor flake status: ${heldNote(scan)}`)
    if (job === undefined) {
      const found = discoverRetries(ledger, { repository, workflow, exclude })
      io.stdout(json ? `${JSON.stringify(found)}\n` : describeRetries(found))
      return 0
    }
    const query = { repository, workflow, job, threshold: limit, exclude }
    const found = flakeStatus(ledger, query)
    // A scan that was held, stopped early or cut off may have missed the newest failure.
    const incomplete = incompleteReason(
      scan,
      ledger,
      io.now(),
      config.retentionDays,
      config.dir === undefined,
    )
    const status = incomplete === null ? found : { ...found, closable: false, incomplete }
    io.stdout(json ? `${JSON.stringify(status)}\n` : describe(status))
    return 0
  } catch (error) {
    const message = `supervisor flake status: ${(error as Error).message}\n`
    if (
      error instanceof FactsError ||
      error instanceof ConfigError ||
      error instanceof LedgerError
    ) {
      io.stderr(message)
      return 1
    }
    if (error instanceof FlakeUsage || (error as { code?: string }).code?.startsWith('ERR_PARSE')) {
      io.stderr(`${message}${FLAKE_HELP}`)
      return 2
    }
    throw error
  }
}

export async function runFlakeCommand(args: string[], io: CliIo): Promise<number> {
  const [subcommand, ...rest] = args
  if (subcommand === '--help' || subcommand === '-h') {
    io.stdout(FLAKE_HELP)
    return 0
  }
  if (subcommand === 'status') return await runStatus(rest, io)
  io.stderr(`Unknown flake subcommand: ${subcommand ?? '(none)'}\n${FLAKE_HELP}`)
  return 2
}
