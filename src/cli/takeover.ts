import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { FLAG, need, TEXT, UsageError } from '../state/context.js'
import { install, localIdle, validateSnapshot } from '../state/handoff.js'
import type { JsonObject } from '../state/json.js'
import {
  STOPPED_EXIT,
  type Stop,
  clearLoopStop,
  readLoopStop,
  refuseWhenStopped,
  setLoopStop,
} from '../state/stop.js'
import { expectObject, parseJson, timestamp, withStateLock } from '../state/store.js'
import type { CliIo } from './run.js'

const required = 'source requires supervisor >=0.5.33 with stop --status --handoff'

async function remote(io: CliIo, target: string, args: string): Promise<JsonObject> {
  // Only fixed flags and a UUID restricted to hex digits and hyphens enter this login-shell script.
  const script =
    'command -v supervisor >/dev/null || { echo "supervisor not found in login PATH" >&2; exit 127; }; exec supervisor ' +
    args
  const result = await io.runProcess(
    'ssh',
    ['-o', 'BatchMode=yes', '--', target, `"$SHELL" -lc '${script}'`],
    { timeoutMs: 60000 },
  )
  if (result.code === STOPPED_EXIT)
    throw new Error(
      'source is fully stopped (exit 3). Check supervisor stop --status on the source',
    )
  if (result.code !== 0)
    throw new Error(`ssh exit ${result.code}: ${result.stderr.trim()} (${required})`)
  return expectObject(parseJson(result.stdout, 'source response'), 'source response')
}

const prefix = 'loop-moved-by-takeover-'
function checkSource(current: unknown, reason: string): void {
  if (
    typeof current === 'string' &&
    (current.startsWith(prefix) || current.startsWith('Taking over loop from ')) &&
    current !== reason
  )
    throw new Error(
      'Source already handed off. Only after confirming the prior destination is stopped, run supervisor resume --loop on the source to allow a new move.',
    )
}

/** Serialize the check and write on the source, including competing SSH sessions. */
export async function claimSource(dir: string, at: string, id: string): Promise<Stop> {
  return await withStateLock(dir, async () => {
    await refuseWhenStopped(dir, 'takeover')
    const reason = prefix + id
    const current = await readLoopStop(dir)
    checkSource(current?.reason, reason)
    if (current?.reason === reason) return current
    return await setLoopStop(dir, at, reason)
  })
}

function confirmStop(data: JsonObject, reason: string): void {
  if (data.loopStopped !== true || data.loopReason !== reason)
    throw new Error('source stop not confirmed')
}

export async function takeover(args: string[], dir: string, io: CliIo): Promise<number> {
  const { values } = parseArgs({ args, options: { from: TEXT, 'dry-run': FLAG } })
  const target = need(values.from, 'from')
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.@:-]*$/.test(target)) throw new UsageError('invalid SSH target')
  const dry = values['dry-run'] === true
  const previous = (await readLoopStop(dir))?.reason ?? ''
  const match = /^Taking over loop from (\S+) \(([a-f0-9-]{36})\)$/.exec(previous)
  const id = match?.[1] === target ? match[2]! : randomUUID()
  const reason = prefix + id
  const localReason = 'Taking over loop from ' + target + ' (' + id + ')'
  const checkLocalStop = async (): Promise<void> => {
    await refuseWhenStopped(dir, 'takeover')
    if ((await readLoopStop(dir))?.reason !== localReason)
      throw new Error('local stop changed; inspect switches')
  }
  let progress = 'source untouched'
  let backup: string | null = null
  try {
    await refuseWhenStopped(dir, 'takeover')
    if (!dry) await setLoopStop(dir, timestamp(io.now()), localReason)
    await localIdle(dir, io.now())
    if (!dry) {
      progress = 'source stop attempted; check supervisor stop --status there'
      await remote(io, target, 'stop --loop --claim ' + id)
      progress =
        'source stop sent; to cancel while this host stays stopped, run supervisor resume --loop on source'
    }
    const data = await remote(
      io,
      target,
      dry ? 'stop --status --preview' : 'stop --status --handoff',
    )
    if (typeof data.stateDir !== 'string') throw new Error(required)
    if (dry) checkSource(data.loopReason, reason)
    else confirmStop(data, reason)
    validateSnapshot(data)
    if (!dry) {
      await withStateLock(dir, async () => {
        await checkLocalStop()
        await localIdle(dir, io.now())
        await install(dir, data, io.now(), (path) => {
          backup = path
        })
      })
      confirmStop(await remote(io, target, 'stop --status'), reason)
      await refuseWhenStopped(dir, 'takeover')
      await clearLoopStop(dir, localReason)
    }
    io.stdout(JSON.stringify({ from: target, stateDir: data.stateDir, dryRun: dry, backup }) + '\n')
    return 0
  } catch (error) {
    io.stderr(
      `takeover: ${progress}; backup=${backup}; check supervisor stop --status locally and retry supervisor takeover --from ${target}${dry ? ' --dry-run' : ''}\n`,
    )
    throw error
  }
}
