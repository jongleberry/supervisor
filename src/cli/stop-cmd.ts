import { parseArgs } from 'node:util'
import { loadConfig, requireStateDir } from '../config/load.js'
import { FLAG, isUsageError, TEXT, UsageError } from '../state/context.js'
import { dumps } from '../state/json.js'
import {
  clearLoopStop,
  clearStop,
  readLoopStop,
  readStop,
  setLoopStop,
  setStop,
  STOPPED_EXIT,
  type Stop,
} from '../state/stop.js'
import { timestamp } from '../state/store.js'
import type { CliIo } from './run.js'

const STOP_HELP = `Usage: supervisor stop [--reason <text>]
       supervisor stop --loop [--reason <text>]
       supervisor stop --status [--loop]
       supervisor resume [--loop]

The stop switch is one file, <stateDir>/stop. While it exists the supervisor takes no action:
"supervisor wait" refuses to start and ends a wait in progress between two hook-harness rounds,
"supervisor state sweep-start" and "supervisor state merge-record" refuse, and the skills run
"supervisor stop --status" before every mutation and every merge. A command that refuses prints one
line and exits ${STOPPED_EXIT}. The "supervisor state" subcommands that only record facts keep working,
so a session can still write down what it saw.

The loop-only switch is a second file, <stateDir>/stop-loop, for a host that no longer runs the
supervisor loop but whose agent sessions still check and record merge authority. While it exists,
"supervisor wait" and "supervisor state sweep-start" refuse with exit ${STOPPED_EXIT}; "supervisor state
merge-record", "supervisor state merge-stack", and "supervisor stop --status" ignore it.

  stop [--reason <text>]   Create the stop file, recording the time and the reason as JSON; a second
                           stop replaces the first
  stop --loop [--reason]   Create the loop-only file the same way
  stop --status            Print both switches; exit ${STOPPED_EXIT} only when the stop file exists
  stop --status --loop     The loop's check: exit ${STOPPED_EXIT} when either file exists
  resume                   Remove both files; exit 0 whether or not they were there
  resume --loop            Remove only the loop-only file

Each prints one line of JSON: {"stopped": <bool>, "at": <time>, "reason": <text>} plus
{"loopStopped": <bool>, "loopAt": <time>, "loopReason": <text>}; "stop --loop" prints only the loop
fields. resume prints what it removed as "was" and "loopWas" (null when not set). None of them takes
the state lock, so a stuck lock never blocks a stop. Creating a file by hand (an empty file is
enough) sets that switch too. The config file is $SUPERVISOR_CONFIG, else .supervisor.json in the
current directory.

Options:
  --reason <text>          Why the supervisor is stopped
  --loop                   Act on the loop-only switch; with --status, also fail on the stop file
  --status                 Report the switches instead of setting one
  -h, --help               Show help
`

function loopFields(stop: Stop | undefined): { [key: string]: string | boolean | null } {
  return stop === undefined
    ? { loopStopped: false }
    : { loopStopped: true, loopAt: stop.at, loopReason: stop.reason }
}

async function stopOrStatus(args: string[], dir: string, io: CliIo): Promise<number> {
  const { values } = parseArgs({ args, options: { reason: TEXT, status: FLAG, loop: FLAG } })
  const loop = values.loop === true
  if (values.status !== true) {
    const at = timestamp(io.now())
    const stop = await (loop ? setLoopStop : setStop)(dir, at, values.reason)
    io.stdout(`${dumps(loop ? loopFields(stop) : { stopped: true, ...stop })}\n`)
    return 0
  }
  if (values.reason !== undefined) {
    throw new UsageError('--status takes no --reason')
  }
  const stop = await readStop(dir)
  const loopStop = await readLoopStop(dir)
  const full = stop === undefined ? { stopped: false } : { stopped: true, ...stop }
  io.stdout(`${dumps({ ...full, ...loopFields(loopStop) })}\n`)
  return stop !== undefined || (loop && loopStop !== undefined) ? STOPPED_EXIT : 0
}

async function resume(args: string[], dir: string, io: CliIo): Promise<number> {
  const { values } = parseArgs({ args, options: { loop: FLAG } })
  const loopWas = await clearLoopStop(dir)
  const loopOut = { loopStopped: false, loopWas: loopWas === undefined ? null : { ...loopWas } }
  if (values.loop === true) {
    io.stdout(`${dumps(loopOut)}\n`)
    return 0
  }
  const was = await clearStop(dir)
  const out = { stopped: false, ...loopOut, was: was === undefined ? null : { ...was } }
  io.stdout(`${dumps(out)}\n`)
  return 0
}

/** `supervisor stop` and `supervisor resume`: set, report, and clear the stop switches. */
export async function runStopCommand(
  name: 'stop' | 'resume',
  args: string[],
  io: CliIo,
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(STOP_HELP)
    return 0
  }
  try {
    const dir = requireStateDir(await loadConfig(io.env, process.cwd()))
    return await (name === 'stop' ? stopOrStatus : resume)(args, dir, io)
  } catch (error) {
    if (isUsageError(error)) {
      io.stderr(`supervisor ${name}: ${(error as Error).message}\n${STOP_HELP}`)
      return 2
    }
    io.stderr(`${(error as Error).message}\n`)
    return 1
  }
}
