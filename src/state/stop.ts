import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dumps, isObject } from '../lib/json.js'

/** The exit code of a command that refused to act, or reported, because the stop switch is set. */
export const STOPPED_EXIT = 3

/** The stop switch as recorded; a file made by hand has neither a time nor a reason. */
export interface Stop {
  at: string | null
  reason: string | null
}

/** A command refused to act because the stop switch is set; the caller exits `STOPPED_EXIT`. */
export class StoppedError extends Error {}

/** The stop switch is this one file. Its existence is the switch; its content only explains it. */
export function stopPath(dir: string): string {
  return join(dir, 'stop')
}

/** The loop-only switch: a second file that stops the loop but leaves merge authority alone. */
export function loopStopPath(dir: string): string {
  return join(dir, 'stop-loop')
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * The stop switch, or undefined when it is not set. No lock is taken, so a stuck state lock never
 * hides a stop. Anything at the path counts: an empty file, text that is not JSON, or an entry that
 * cannot be read all mean stopped.
 */
export async function readStop(dir: string): Promise<Stop | undefined> {
  return await readSwitch(stopPath(dir))
}

/** The loop-only switch, or undefined when it is not set. Read exactly like `readStop`. */
export async function readLoopStop(dir: string): Promise<Stop | undefined> {
  return await readSwitch(loopStopPath(dir))
}

async function readSwitch(path: string): Promise<Stop | undefined> {
  let content: string
  try {
    content = await readFile(path, 'utf8')
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    return missing ? undefined : { at: null, reason: null }
  }
  let record: unknown
  try {
    record = JSON.parse(content)
  } catch {
    record = undefined
  }
  return isObject(record)
    ? { at: text(record.at), reason: text(record.reason) }
    : { at: null, reason: null }
}

async function writeSwitch(dir: string, path: string, stop: Stop): Promise<Stop> {
  await mkdir(dir, { recursive: true })
  // A directory at the path counts as stopped; rename cannot replace it, so remove it first.
  if ((await lstat(path).catch(() => undefined))?.isDirectory() === true) {
    await rm(path, { recursive: true, force: true })
  }
  // Write beside the switch and rename over it, so a check never sees it missing and a failed
  // write leaves the earlier switch in place.
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, `${dumps({ ...stop })}\n`, { mode: 0o600 })
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
  return stop
}

/** Set the stop switch, replacing an earlier one. Takes no lock. */
export async function setStop(dir: string, at: string, reason: string | undefined): Promise<Stop> {
  return await writeSwitch(dir, stopPath(dir), { at, reason: text(reason) })
}

/** Set the loop-only switch, replacing an earlier one. Takes no lock. */
export async function setLoopStop(
  dir: string,
  at: string,
  reason: string | undefined,
): Promise<Stop> {
  return await writeSwitch(dir, loopStopPath(dir), { at, reason: text(reason) })
}

/** Remove the stop switch and return what it held; undefined when it was not set. Takes no lock. */
export async function clearStop(dir: string): Promise<Stop | undefined> {
  const stop = await readStop(dir)
  await rm(stopPath(dir), { recursive: true, force: true })
  return stop
}

/** Remove only the loop-only switch and return what it held. Takes no lock. */
export async function clearLoopStop(
  dir: string,
  expectedReason?: string,
): Promise<Stop | undefined> {
  const stop = await readLoopStop(dir)
  if (expectedReason !== undefined && stop?.reason !== expectedReason)
    throw new Error('local stop changed; inspect switches')
  await rm(loopStopPath(dir), { recursive: true, force: true })
  return stop
}

function refusal(command: string, path: string, stop: Stop, clear: string): StoppedError {
  const since = stop.at === null ? '' : ` since ${stop.at}`
  const why = stop.reason === null ? '' : ` (${stop.reason})`
  return new StoppedError(`${command}: stopped by ${path}${since}${why}; "${clear}" clears it`)
}

/**
 * Throw `StoppedError`, with one line that names the file, when the stop switch is set. With
 * `loop`, the loop-only switch refuses too: `wait` and `sweep-start` pass it, merge commands do not.
 */
export async function refuseWhenStopped(dir: string, command: string, loop = false): Promise<void> {
  const stop = await readStop(dir)
  if (stop !== undefined) {
    throw refusal(command, stopPath(dir), stop, 'supervisor resume')
  }
  const loopStop = loop ? await readLoopStop(dir) : undefined
  if (loopStop !== undefined) {
    throw refusal(command, loopStopPath(dir), loopStop, 'supervisor resume --loop')
  }
}
