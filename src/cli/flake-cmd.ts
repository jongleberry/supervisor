import { parseArgs } from 'node:util'
import { DEFAULT_FLAKE_CLOSE_AFTER } from '../config/defaults.js'
import { ConfigError, loadConfig } from '../config/load.js'
import { MAX_RUNS } from '../flake/fetch.js'
import { flakeStatus, type FlakeStatus } from '../flake/status.js'
import { FactsError, REPOSITORY } from '../policy/facts-gh.js'
import { FLAG, TEXT, TEXTS } from '../state/context.js'
import type { CliIo } from './run.js'

export const FLAKE_HELP = `Usage: supervisor flake status <owner>/<repo> --workflow <file> --job <name>
                              [--exclude-run <id>]... [--close-after <n>] [--json]

Computes a flaky job's status live from GitHub Actions run history and stores nothing. Reads the
runs of one workflow on the default branch and in the merge queue (merge_group runs) with
"gh api" GET requests, newest first, at most ${MAX_RUNS} runs in all.

Reports the time of the last occurrence (a failed run, or a pass-on-retry), the green runs since it,
whether that count has reached the close threshold, and every pass-on-retry: a run whose latest
attempt passed after an earlier attempt of the same commit failed. A pass-on-retry is an
occurrence, so it resets the green count. A flake issue closes at the threshold. With no
occurrence in the runs read, the count is every green run read.

Infrastructure outages: this command has no outage feed. Check the provider's status page (the
service-status skill) for the failure time and pass the coinciding runs with --exclude-run; they
are left out of every count.

The threshold is flake.closeAfterGreenRuns in the config ($SUPERVISOR_CONFIG, else
.supervisor.json in the current directory; ${DEFAULT_FLAKE_CLOSE_AFTER} when there is no config
file), unless --close-after is given.

Exit codes:
  0  Reported (closable or not: read "closable")
  1  A gh call failed, or the config is unreadable
  2  Usage error

Options:
  --workflow <file>     Workflow file name, such as ci.yml
  --job <name>          Exact job name (a matrix job's name includes its parameters)
  --exclude-run <id>    A run id to leave out as an outage; repeatable
  --close-after <n>     Close threshold in green runs, instead of the config
  --json                Print one JSON object
  -h, --help            Show help
`

const WORKFLOW = /^[\w.-]+\.ya?ml$/
const RUN_ID = /^[1-9]\d{0,14}$/
const COUNT = /^[1-9]\d{0,2}$/

class FlakeUsage extends Error {}

async function threshold(flag: string | undefined, io: CliIo): Promise<number> {
  if (flag !== undefined) {
    if (!COUNT.test(flag)) {
      throw new FlakeUsage(`--close-after '${flag}' must be a positive integer`)
    }
    return Number(flag)
  }
  try {
    return (await loadConfig(io.env, process.cwd())).config.flake.closeAfterGreenRuns
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause
    if (error instanceof ConfigError && cause?.code === 'ENOENT') return DEFAULT_FLAKE_CLOSE_AFTER
    throw error
  }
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
    `excluded runs: ${status.excluded.length === 0 ? 'none' : status.excluded.join(', ')}`,
    `runs read: ${status.runsRead}${status.truncated ? ' (older runs exist beyond the cap)' : ''}`,
  ]
  return `${lines.join('\n')}\n`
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
    if (job === undefined || job === '') throw new FlakeUsage('--job is required')
    const exclude = (values['exclude-run'] ?? []).map((id) => {
      if (!RUN_ID.test(id)) throw new FlakeUsage(`--exclude-run '${id}' must be a run id`)
      return Number(id)
    })
    const limit = await threshold(values['close-after'], io)
    const query = { repository, workflow, job, threshold: limit, exclude }
    const status = await flakeStatus(io.runProcess, query)
    io.stdout(values.json === true ? `${JSON.stringify(status)}\n` : describe(status))
    return 0
  } catch (error) {
    const message = `supervisor flake status: ${(error as Error).message}\n`
    if (error instanceof FactsError || error instanceof ConfigError) {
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
