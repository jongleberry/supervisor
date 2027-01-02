import { resolveConfigPath } from '../config/load.js'
import { startMcpServer } from '../mcp/server.js'
import type { ShepherdStatus } from '../shepherd/types.js'
import type { ShepherdStack } from '../shepherd/stack.js'
import { runProcess, type RunProcess } from '../lib/process.js'
import { runAuthCommand } from './auth-cmd.js'
import { validateConfigFile } from '../config/validate.js'
import { runCiCommand } from './ci-cmd.js'
import { runDiffCheck } from './diff-check-cmd.js'
import { runDiff } from './diff-cmd.js'
import { runDiffQuestions } from './diff-questions-cmd.js'
import { runFlakeCommand } from './flake-cmd.js'
import { runGitLocksCommand } from './git-locks-cmd.js'
import type { GitProcessCheck } from './git-process.js'
import { HELP_TEXT } from './help.js'
import { runMergeCommand } from './merge-cmd.js'
import { runPolicyCommand } from './policy-cmd.js'
import { runPreflightCommand } from './preflight-cmd.js'
import { runPrepushCommand } from './prepush-cmd.js'
import { runPrCommand } from './pr-cmd.js'
import { runReposCommand } from './repos-cmd.js'
import { runSessionIds } from './session-ids-cmd.js'
import { shepherdStatus } from '../shepherd/status.js'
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
  let target
  try {
    target = rest[0] || resolveConfigPath(io.env, process.cwd())
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`)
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

const COMMANDS = new Map<string, (args: string[], io: CliIo) => Promise<number>>([
  ['config', runConfigCommand],
  ['auth', runAuthCommand],
  ['policy', runPolicyCommand],
  ['diff', runDiff],
  ['diff-check', runDiffCheck],
  ['diff-questions', runDiffQuestions],
  ['ci', runCiCommand],
  ['flake', runFlakeCommand],
  ['prepush', runPrepushCommand],
  ['merge', runMergeCommand],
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
  if (command === 'stop' || command === 'resume' || command === 'takeover') {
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
