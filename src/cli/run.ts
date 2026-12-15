import { startMcpServer } from '../mcp/server.js'
import type { ShepherdStatus } from '../policy/facts-readiness.js'
import type { ShepherdStack } from '../state/merge-stack.js'
import { runProcess, type RunProcess } from '../state/process.js'
import { runAuthCommand } from './auth-cmd.js'
import { validateConfigFile } from './config-validate.js'
import { runCiCommand } from './ci-cmd.js'
import { runDiffCheck } from './diff-check-cmd.js'
import { runFlakeCommand } from './flake-cmd.js'
import { runGitLocksCommand } from './git-locks-cmd.js'
import type { GitProcessCheck } from './git-process.js'
import { runPolicyCommand } from './policy-cmd.js'
import { runPreflightCommand } from './preflight-cmd.js'
import { runPrepushCommand } from './prepush-cmd.js'
import { runPrCommand } from './pr-cmd.js'
import { runReposCommand } from './repos-cmd.js'
import { runSessionIds } from './session-ids-cmd.js'
import { shepherdStatus } from './shepherd-status.js'
import { runStateCommand } from './state-cmd.js'
import type { BundledShepherdVersion, LatestVersion } from './preflight-versions.js'
import { runStopCommand } from './stop-cmd.js'
import { getVersion } from './version.js'
import { runWaitCommand } from './wait-cmd.js'

export interface CliIo {
  env: Record<string, string | undefined>
  stdout: (text: string) => void
  stderr: (text: string) => void
  startMcp: (version: string) => Promise<unknown>
  /** Runs `gh` and other external commands; tests replace it so nothing is spawned. */
  runProcess: RunProcess
  /** pr-shepherd's read-only status; tests replace it so nothing is read from GitHub. */
  shepherdStatus: ShepherdStatus
  /** pr-shepherd's read of one native stack; tests replace it so nothing is read from GitHub. */
  shepherdStack?: ShepherdStack
  /** Whether a git process may be working in a repository; tests replace it so none is scanned. */
  gitProcessRunning?: GitProcessCheck
  /** Where the default git-process check reads processes from; defaults to `/proc`. */
  procRoot?: string
  /** The latest published supervisor version for preflight; tests replace it so no registry is read. */
  latestVersion?: LatestVersion
  /** The bundled pr-shepherd's version for preflight; tests replace it. */
  bundledShepherdVersion?: BundledShepherdVersion
  now: () => Date
  /** HTTP transport for in-process relay polling; defaults to global `fetch`. */
  fetch?: typeof fetch
  /** Sleep between relay polls; defaults to hook-harness's timer. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  /** Timeout signal factory for relay polling; defaults to `AbortSignal.timeout`. */
  timeoutSignal?: (ms: number) => AbortSignal
}

export const defaultCliIo: CliIo = {
  env: process.env,
  stdout: (text) => {
    process.stdout.write(text)
  },
  stderr: (text) => {
    process.stderr.write(text)
  },
  startMcp: startMcpServer,
  runProcess,
  shepherdStatus,
  now: () => new Date(),
}

const HELP_TEXT = `Usage: supervisor <command> [options]

Commands:
  auth check <owner>/<repo> <login> [--json]
                                       Check live whether a user may run comment commands on a repo
  config validate [path]               Validate a config JSON file (defaults to $SUPERVISOR_CONFIG)
  policy explain <dir> [path] [--supervisor-policy]
                                       Explain policy rules for a repo or path
  policy check <owner>/<repo> <pr> [--dir <d>]
                                       Read a PR from GitHub and evaluate it against policies
  policy check [--dir <d>] --input <f> Evaluate a written input file against policies
  policy log [--since <iso>] [--repo <o/r>] [--pr <o/r#N>] [--outcome <o>] [--json]
                                       Print the merge-policy decision log
  policy classify-prepare <owner>/<repo> <pr> --dir <d> --out <o>
                                       Write the input file for each repo/<name> classifier
  policy classify-answer --out <o> --name <n> --reply-file <f>
                                       Check one classifier reply, then write it to its answer path
  policy classify-collect --out <o> [--reviewer <a>]
                                       Check answers, map final review, and write classifier results
  diff-check <owner>/<repo> <pr> [--check <c>] [--json]
                                       Scan a PR diff for always-human and flake-fix trade-off hits
  diff-check --diff <file>             Scan a unified diff file the same way
  flake status <owner>/<repo> --workflow <f> [--job <n>] [--exclude-run <id>]... [--json]
                                       Scan, then read a flaky job's status from the CI ledger: green runs
                                       since its last failure or pass-on-retry, and whether it may close;
                                       without --job, the jobs that passed on retry
  ci ingest [--json]                   Append relay workflow_job events to the CI ledger
  ci scan <owner>/<repo> [--floor <n>] [--json]
                                       Fill the CI ledger from run history, holding when quota is low
  ci miss-rate <owner>/<repo> --start <day> --end <day> [--json]
                                       Failures and test-plan verdicts of a report period; covered says if complete
  prepush [--range <a>..<b>]         Scan outgoing commits for private names, emails, hostnames
  prepush install                      Install the git pre-push hook
  state <subcommand> [options]         Update the loop's state.json (see: supervisor state --help)
  wait [--advance]                     Wait for events of every owner that need action
  stop [--loop] [--reason <text>]      Set the stop switch; --loop stops only the loop, not merges
  stop --status [--loop]               Report the switches (exit 3 for the stop file; --loop: either)
  resume [--loop]                      Clear both switches, or with --loop only the loop-only one
  preflight [--json] [--enforce-scope <owner>...]
                                       Check supervisor, config, gh, pr-shepherd, hook-harness, stop, and labels
  repos [--owner <owner>] [--json]     List the repositories the config selects (archived ones dropped)
  repos --check <owner>/<repo>         Check live that a repository is not archived; exit 1 if it is
  git-locks [--remove-safe] [--json]   List .git/*.lock files in configured checkouts; remove stale ones
  session-ids [--json]                 Print this session's ids (harness, herdr pane, machine) for pr_create/pr_update
  pr create|update <arguments.json>    Write a PR using MCP arguments and print JSON
  pr list <owner>/<repo> [--json]      List open PRs carrying a supervisor provenance section
  pr ownership <owner>/<repo> --sessions <f> [--apply-taxonomy --pr <N>...] [--json]
                                       Report PRs whose owner session is stale, unknown or unowned, and
                                       milestone/project drift from the closing issue
  mcp                                  Start the stdio MCP server

Options:
  -h, --help                           Show help
  -V, --version                        Show version
`

async function runConfigCommand(args: string[], io: CliIo): Promise<number> {
  const [subcommand, ...rest] = args
  if (subcommand !== 'validate') {
    io.stderr(`Unknown config subcommand: ${subcommand ?? '(none)'}\n${HELP_TEXT}`)
    return 2
  }
  if (rest.length > 1) {
    io.stderr(`Unexpected arguments: ${rest.slice(1).join(' ')}\n${HELP_TEXT}`)
    return 2
  }
  const target = rest[0] || io.env.SUPERVISOR_CONFIG
  if (!target) {
    io.stderr('Missing config path: pass a file path or set SUPERVISOR_CONFIG\n')
    return 2
  }
  const result = await validateConfigFile(target)
  if (result.valid) {
    io.stdout(`Valid: ${target}\n`)
    return 0
  }
  for (const error of result.errors) {
    io.stderr(`${error.path}: ${error.message}\n`)
  }
  return 1
}

/** The commands that take only their arguments and the io. */
const COMMANDS = new Map<string, (args: string[], io: CliIo) => Promise<number>>([
  ['auth', runAuthCommand],
  ['policy', runPolicyCommand],
  ['diff-check', runDiffCheck],
  ['ci', runCiCommand],
  ['flake', runFlakeCommand],
  ['prepush', runPrepushCommand],
  ['state', runStateCommand],
  ['wait', runWaitCommand],
  ['preflight', runPreflightCommand],
  ['repos', runReposCommand],
  ['git-locks', runGitLocksCommand],
  ['pr', runPrCommand],
  ['session-ids', runSessionIds],
])

export async function runCli(argv: string[], io: CliIo = defaultCliIo): Promise<number> {
  const [command, ...rest] = argv
  if (!command) {
    io.stderr(HELP_TEXT)
    return 2
  }
  if (command === '--help' || command === '-h') {
    io.stdout(HELP_TEXT)
    return 0
  }
  if (command === '--version' || command === '-V') {
    io.stdout(`${getVersion()}\n`)
    return 0
  }
  const handler = COMMANDS.get(command)
  if (handler) {
    return await handler(rest, io)
  }
  if (command === 'config') {
    return await runConfigCommand(rest, io)
  }
  if (command === 'stop' || command === 'resume') {
    return await runStopCommand(command, rest, io)
  }
  if (command === 'mcp') {
    if (rest.length > 0) {
      io.stderr(`Unexpected arguments for mcp: ${rest.join(' ')}\n${HELP_TEXT}`)
      return 2
    }
    await io.startMcp(getVersion())
    return 0
  }
  io.stderr(`Unknown command: ${command}\n${HELP_TEXT}`)
  return 2
}
