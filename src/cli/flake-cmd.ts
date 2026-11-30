import { parseArgs } from 'node:util'
import { DEFAULT_FLAKE_CLOSE_AFTER } from '../config/defaults.js'
import { ConfigError, loadConfig } from '../config/load.js'
import { discoverRetries, type RetryDiscovery } from '../flake/discover.js'
import { flakeStatus, type FlakeStatus } from '../flake/status.js'
import { FactsError, REPOSITORY } from '../policy/facts-gh.js'
import { FLAG, TEXT, TEXTS } from '../state/context.js'
import { FLAKE_HELP } from './flake-help.js'
import type { CliIo } from './run.js'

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
    // Only an unnamed config that is absent falls back; a named file that is missing is an error.
    if (!io.env.SUPERVISOR_CONFIG && cause?.code === 'ENOENT') return DEFAULT_FLAKE_CLOSE_AFTER
    throw error
  }
}

const readNote = (status: { runsRead: number; truncated: boolean; excluded: number[] }) =>
  [
    `excluded runs: ${status.excluded.length === 0 ? 'none' : status.excluded.join(', ')}`,
    `runs read: ${status.runsRead}${status.truncated ? ' (older runs exist beyond the cap)' : ''}`,
  ].join('\n')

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
    if (job === undefined) {
      const found = await discoverRetries(io.runProcess, { repository, workflow, exclude })
      io.stdout(json ? `${JSON.stringify(found)}\n` : describeRetries(found))
      return 0
    }
    const limit = await threshold(values['close-after'], io)
    const query = { repository, workflow, job, threshold: limit, exclude }
    const status = await flakeStatus(io.runProcess, query)
    io.stdout(json ? `${JSON.stringify(status)}\n` : describe(status))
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
