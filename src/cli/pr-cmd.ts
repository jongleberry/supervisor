import { parseArgs } from 'node:util'
import { REPOSITORY } from '../lib/gh-api.js'
import { auditPullRequest } from '../pr/audit-pull.js'
import { formatAudit } from '../pr/pr-audit.js'
import { listProvenancePulls } from '../pr/list.js'
import { runOwnership } from './pr-ownership-cmd.js'
import { runPrWrite } from './pr-write-cmd.js'
import { FLAG, UsageError } from '../state/context.js'
import { dumps } from '../lib/json.js'
import type { CliIo } from './run.js'

const PR_HELP = `Usage: supervisor pr list <owner>/<repo> [--json]
       supervisor pr audit <owner>/<repo> <pr> [--json]
       supervisor pr ownership <owner>/<repo> --sessions <file> [--apply-taxonomy --pr <N>...] [--json]
       supervisor pr validate|create|update --input <file>

Lists open pull requests in <owner>/<repo> whose description holds a supervisor
provenance section (opened by "<!-- supervisor:provenance v1 -->"), or, for older pull
requests, a provenance comment posted by the author (a comment whose first line is that
marker). Paginates through the GitHub GraphQL API.

Output is one line per pull request ("<owner>/<repo>#<N>  <title>", with "[draft] " for
drafts) sorted by pull request number, or one JSON array with --json.

"ownership" reports stale and unowned claims and taxonomy drift (supervisor pr ownership --help).

"validate", "create" and "update" check or write a pull request's title, description and
provenance section, as the MCP tools do (supervisor pr create --help).

"audit" reads one pull request live and reports, without writing anything, the open issues its
removals (deleted files, exports, routes, package scripts) may supersede, the milestone it is
completing (blocking in pr_update, a finding here), and the projects it nearly completes
(advisory). It exits 0 when it reports findings and 1 only when GitHub cannot be read.

Options:
  --json       Print a JSON array of {repository, number, title, url, isDraft} objects
               (audit: one {errors, advisories, warnings} object)
  -h, --help   Show help
`

function singleLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ')
}

async function runList(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(PR_HELP)
    return 0
  }
  let json: boolean
  let repository: string
  try {
    const parsed = parseArgs({
      args,
      options: { json: FLAG },
      allowPositionals: true,
    })
    json = parsed.values.json === true
    if (parsed.positionals.length !== 1) {
      throw new UsageError('expected exactly one <owner>/<repo> argument')
    }
    repository = parsed.positionals[0]!
    if (!REPOSITORY.test(repository)) {
      throw new UsageError(`'${repository}' must look like owner/repo`)
    }
  } catch (error) {
    io.stderr(`supervisor pr list: ${(error as Error).message}\n${PR_HELP}`)
    return 2
  }
  try {
    const pulls = await listProvenancePulls(io.runProcess, repository)
    if (json) {
      io.stdout(`${dumps(pulls.map((pull) => ({ ...pull })))}\n`)
    } else {
      for (const pull of pulls) {
        const prefix = pull.isDraft ? '[draft] ' : ''
        io.stdout(`${pull.repository}#${pull.number}  ${prefix}${singleLine(pull.title)}\n`)
      }
    }
    return 0
  } catch (error) {
    io.stderr(`supervisor pr list: ${(error as Error).message}\n`)
    return 1
  }
}

async function runAudit(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(PR_HELP)
    return 0
  }
  let json: boolean
  let repository: string
  let pr: number
  try {
    const parsed = parseArgs({ args, options: { json: FLAG }, allowPositionals: true })
    json = parsed.values.json === true
    if (parsed.positionals.length !== 2) {
      throw new UsageError('expected <owner>/<repo> and a pull request number')
    }
    repository = parsed.positionals[0]!
    if (!REPOSITORY.test(repository)) {
      throw new UsageError(`'${repository}' must look like owner/repo`)
    }
    pr = Number(parsed.positionals[1])
    if (!Number.isSafeInteger(pr) || pr < 1) {
      throw new UsageError(`'${parsed.positionals[1]}' must be a positive pull request number`)
    }
  } catch (error) {
    io.stderr(`supervisor pr audit: ${(error as Error).message}\n${PR_HELP}`)
    return 2
  }
  try {
    const audit = await auditPullRequest(repository, pr, {
      env: io.env,
      cwd: process.cwd(),
      runProcess: io.runProcess,
    })
    if (json) {
      io.stdout(`${dumps({ ...audit })}\n`)
    } else {
      const lines = formatAudit(audit)
      io.stdout(lines.length > 0 ? `${lines.join('\n')}\n` : 'No findings.\n')
    }
    return 0
  } catch (error) {
    io.stderr(`supervisor pr audit: ${(error as Error).message}\n`)
    return 1
  }
}

/** `supervisor pr`: pull-request selection commands for sweeps and triage. */
export async function runPrCommand(args: string[], io: CliIo): Promise<number> {
  const [subcommand, ...rest] = args
  if (subcommand === '--help' || subcommand === '-h') {
    io.stdout(PR_HELP)
    return 0
  }
  if (subcommand === 'list') {
    return await runList(rest, io)
  }
  if (subcommand === 'ownership') {
    return await runOwnership(rest, io)
  }
  if (subcommand === 'audit') {
    return await runAudit(rest, io)
  }
  if (subcommand === 'validate' || subcommand === 'create' || subcommand === 'update') {
    return await runPrWrite(subcommand, rest, io)
  }
  io.stderr(`Unknown pr subcommand: ${subcommand ?? '(none)'}\n${PR_HELP}`)
  return 2
}
