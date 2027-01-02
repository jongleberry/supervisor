import { DEFAULT_PROMPT_HISTORY, DEFAULT_PROMPT_QUOTA } from '../config/defaults.js'
import { loadConfig, requireStateDir } from '../config/load.js'
import { isUsageError, UsageError } from '../state/context.js'
import { dumps } from '../lib/json.js'
import { StoppedError, STOPPED_EXIT } from '../state/stop.js'
import { timestamp } from '../state/store.js'
import { runMergeCommand } from './merge-cmd.js'
import type { CliIo } from './run.js'
import { runLateReview, runUpdateCheckScript } from './state-check-cmds.js'
import type { StateContext } from './state-context.js'
import { STATE_HELP } from './state-help.js'
import { runPromptNext, runPromptPlan, runPromptRecord } from './state-prompt-cmds.js'
import {
  runAdvance,
  runAnnotateRoute,
  runReviewed,
  runRoute,
  runUpdateCheckDone,
  runWatch,
} from './state-record-cmds.js'
import { closestSubcommand } from './state-suggest.js'
import {
  runPromoteRecord,
  runSweepDone,
  runSweepRelease,
  runSweepStart,
} from './state-sweep-cmds.js'
import { runAppend, runRemove, runSet, runShow } from './state-value-cmds.js'

/** Each subcommand; only `late-review` answers with an exit code, and the others exit 0. */
const COMMANDS: Record<string, (args: string[], ctx: StateContext) => Promise<number | void>> = {
  show: runShow,
  set: runSet,
  append: runAppend,
  remove: runRemove,
  'sweep-start': runSweepStart,
  'sweep-done': runSweepDone,
  'sweep-release': runSweepRelease,
  'promote-record': runPromoteRecord,
  'advance-hh': runAdvance,
  route: runRoute,
  'annotate-route': runAnnotateRoute,
  'sp-record': runPromptRecord,
  'sp-next': runPromptNext,
  reviewed: runReviewed,
  watch: runWatch,
  'update-check-done': runUpdateCheckDone,
  'late-review': runLateReview,
  'sp-plan': runPromptPlan,
  'update-check-script': runUpdateCheckScript,
}

/** The older names of `supervisor merge <subcommand>`, kept while callers move to the new ones. */
const MERGE_NAMES: Record<string, string> = {
  'merge-record': 'record',
  'merge-records': 'records',
  'merge-stack': 'stack',
}

async function dispatch(name: string, args: string[], ctx: StateContext): Promise<number> {
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined
  if (command === undefined) {
    const close = closestSubcommand(name, [COMMANDS, MERGE_NAMES].flatMap(Object.keys))
    const hint = close === undefined ? '' : `; did you mean "${close}"?`
    throw new UsageError(`unknown subcommand "${name}"${hint}`)
  }
  return (await command(args, ctx)) ?? 0
}

export async function runStateCommand(args: string[], io: CliIo): Promise<number> {
  const [name, ...rest] = args
  if (name === undefined) {
    io.stderr(STATE_HELP)
    return 2
  }
  if (Object.hasOwn(MERGE_NAMES, name)) {
    return await runMergeCommand([MERGE_NAMES[name]!, ...rest], io)
  }
  if ([name, rest[0]].some((arg) => arg === '--help' || arg === '-h')) {
    io.stdout(STATE_HELP)
    return 0
  }
  try {
    const loaded = await loadConfig(io.env, process.cwd())
    return await dispatch(name, rest, {
      dir: requireStateDir(loaded),
      history: loaded.config.scheduledPrompts?.history ?? DEFAULT_PROMPT_HISTORY,
      quota: loaded.config.scheduledPrompts?.quota ?? DEFAULT_PROMPT_QUOTA,
      owners: [...new Set(loaded.config.scopes.map((scope) => scope.owner))],
      run: io.runProcess,
      now: () => timestamp(io.now()),
      print: (value) => {
        io.stdout(`${dumps(value)}\n`)
      },
      write: io.stdout,
    })
  } catch (error) {
    if (isUsageError(error)) {
      io.stderr(`supervisor state: ${(error as Error).message}\n${STATE_HELP}`)
      return 2
    }
    io.stderr(`${(error as Error).message}\n`)
    return error instanceof StoppedError ? STOPPED_EXIT : 1
  }
}
