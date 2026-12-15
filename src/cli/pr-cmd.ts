import { readFile } from 'node:fs/promises'
import { handlePrCreate, handlePrUpdate } from '../mcp/pr-tools.js'
import { parseArgs } from 'node:util'
import { resolvePrAudit } from '../config/pr-audit.js'
import { REPOSITORY } from '../policy/facts-gh.js'
import { readPull } from '../pr/github.js'
import { removeProvenanceSection } from '../pr/provenance-section.js'
import { auditPr, formatAudit } from '../pr/pr-audit.js'
import { listProvenancePulls } from '../pr/list.js'
import { runOwnership } from './pr-ownership-cmd.js'
import { FLAG, UsageError } from '../state/context.js'
import { dumps, isObject } from '../state/json.js'
import type { CliIo } from './run.js'

const PR_HELP = `Usage: supervisor pr list <owner>/<repo> [--json]
       supervisor pr create|update <arguments.json>
       supervisor pr audit <owner>/<repo> <pr> [--json]
       supervisor pr ownership <owner>/<repo> --sessions <file> [--apply-taxonomy --pr <N>...] [--json]

Lists open pull requests in <owner>/<repo> whose description holds a supervisor
provenance section (opened by "<!-- supervisor:provenance v1 -->"), or, for older pull
requests, a provenance comment posted by the author (a comment whose first line is that
marker). Paginates through the GitHub GraphQL API.

Output is one line per pull request ("<owner>/<repo>#<N>  <title>", with "[draft] " for
drafts) sorted by pull request number, or one JSON array with --json.

"create" and "update" take the corresponding MCP tool arguments as a JSON file and print
the JSON result, including warnings.

"ownership" reports stale and unowned claims and taxonomy drift (supervisor pr ownership --help).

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
    const pull = await readPull(io.runProcess, repository, pr)
    const { route, limit } = await resolvePrAudit(io.env, process.cwd(), repository)
    const audit = await auditPr(
      io.runProcess,
      repository,
      pr,
      removeProvenanceSection(pull.body),
      route,
      limit,
    )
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
  if (subcommand === 'create' || subcommand === 'update') {
    if (rest.length !== 1) {
      io.stderr(PR_HELP)
      return 2
    }
    try {
      const input: unknown = JSON.parse(await readFile(rest[0]!, 'utf8'))
      if (!isObject(input)) throw new Error('Expected a JSON object')
      const write = subcommand === 'create' ? handlePrCreate : handlePrUpdate
      const result = await write(input, {
        env: io.env,
        cwd: process.cwd(),
        runProcess: io.runProcess,
      })
      const [message] = result.content
      if (result.isError) throw new Error(message.text)
      io.stdout(message.text + '\n')
      return 0
    } catch (error) {
      io.stderr(`supervisor pr ${subcommand}: ${(error as Error).message}\n`)
      return 1
    }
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
  io.stderr(`Unknown pr subcommand: ${subcommand ?? '(none)'}\n${PR_HELP}`)
  return 2
}
