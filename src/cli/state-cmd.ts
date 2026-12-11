import { DEFAULT_PROMPT_HISTORY, DEFAULT_PROMPT_QUOTA } from '../config/defaults.js'
import { ConfigError, loadConfig, requireStateDir } from '../config/load.js'
import { advanceHookHarness, lateReview, updateCheck } from '../state/commands-external.js'
import { mergeRecord, mergeRecords } from '../state/commands-merge.js'
import { mergeStack } from '../state/merge-stack.js'
import { shepherdStack } from './shepherd-stack.js'
import { appendValue, removeValue, setValue } from '../state/commands-path.js'
import { promoteRecord } from '../state/commands-promote.js'
import {
  scheduledPromptNext,
  scheduledPromptPlan,
  scheduledPromptRecord,
} from '../state/commands-prompts.js'
import { annotateRoute, reviewed, route, show } from '../state/commands-records.js'
import { sweepDone, sweepRelease, sweepStart } from '../state/commands-sweep.js'
import { watch } from '../state/commands-watch.js'
import { updateCheckDone } from '../state/update-check-done.js'
import { isUsageError, UsageError, type StateContext } from '../state/context.js'
import { dumps } from '../state/json.js'
import { refuseWhenStopped, StoppedError, STOPPED_EXIT } from '../state/stop.js'
import { timestamp, withStateLock } from '../state/store.js'
import type { CliIo } from './run.js'
import { STATE_HELP } from './state-help.js'
import { closestSubcommand } from './state-suggest.js'

type Locked = (args: string[], ctx: StateContext) => Promise<void>

/** The subcommands that hold the state lock for their whole read-modify-write. */
const LOCKED: Record<string, Locked> = {
  show,
  set: setValue,
  append: appendValue,
  remove: removeValue,
  'sweep-start': sweepStart,
  'sweep-done': sweepDone,
  'sweep-release': sweepRelease,
  'promote-record': promoteRecord,
  'advance-hh': advanceHookHarness,
  route,
  'annotate-route': annotateRoute,
  'sp-record': scheduledPromptRecord,
  'sp-next': scheduledPromptNext,
  reviewed,
  watch,
  'update-check-done': updateCheckDone,
}

/** The subcommands that read only, call the forge, or take the lock themselves. */
const UNLOCKED: Record<string, (args: string[], ctx: StateContext) => Promise<number>> = {
  // Checks the pull request first and takes the lock only to append the record.
  'merge-record': mergeRecord,
  // Checks every layer first and takes the lock only to append all the records at once.
  'merge-stack': mergeStack,
  'late-review': lateReview,
  'merge-records': mergeRecords,
  // Reads the state without a lock and writes nothing.
  'sp-plan': async (args, ctx) => {
    await scheduledPromptPlan(args, ctx)
    return 0
  },
  'update-check-script': async (args, ctx) => {
    updateCheck(args, ctx)
    return 0
  },
}

/** The subcommands that start or allow an action, so they refuse while the stop switch is set. */
const ACTS = ['sweep-start']

async function dispatch(name: string, args: string[], ctx: StateContext): Promise<number> {
  if (Object.hasOwn(UNLOCKED, name)) {
    return await UNLOCKED[name]!(args, ctx)
  }
  const command = Object.hasOwn(LOCKED, name) ? LOCKED[name] : undefined
  if (command === undefined) {
    const close = closestSubcommand(name, [...Object.keys(LOCKED), ...Object.keys(UNLOCKED)])
    const hint = close === undefined ? '' : `; did you mean "${close}"?`
    throw new UsageError(`unknown subcommand "${name}"${hint}`)
  }
  if (ACTS.includes(name)) {
    // Checked before the lock is taken, so a stuck lock never delays the refusal.
    await refuseWhenStopped(ctx.dir, `supervisor state ${name}`, true)
  }
  return await withStateLock(ctx.dir, async () => {
    if (ACTS.includes(name)) {
      // Checked again under the lock: a stop set while this waited for the lock must still refuse.
      await refuseWhenStopped(ctx.dir, `supervisor state ${name}`, true)
    }
    await command(args, ctx)
    return 0
  })
}

export async function runStateCommand(args: string[], io: CliIo): Promise<number> {
  const [name, ...rest] = args
  if (name === undefined) {
    io.stderr(STATE_HELP)
    return 2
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
      loaded,
      run: io.runProcess,
      env: io.env,
      shepherdStatus: io.shepherdStatus,
      shepherdStack: io.shepherdStack ?? shepherdStack,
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
    const need =
      (name === 'merge-record' || name === 'merge-stack') && error instanceof ConfigError
        ? `\n${name} runs the policy check itself from the supervisor config, so it needs a valid one ($SUPERVISOR_CONFIG or .supervisor.json)`
        : ''
    io.stderr(`${(error as Error).message}${need}\n`)
    return error instanceof StoppedError ? STOPPED_EXIT : 1
  }
}
