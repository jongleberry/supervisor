import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig } from '../config/load.js'
import type { PullCheckResult } from '../policy/pull-check.js'
import { withLock } from '../state/lock.js'
import { buildEntry, buildHoldEntry, type LogEntry, type LogSource } from './entry.js'

/** The log keeps this many of the newest entries; an append past it drops the oldest. */
export const MAX_ENTRIES = 1000

export const logPath = (dir: string): string => join(dir, 'policy-log.jsonl')
/**
 * Where `merge-stack` writes a layer it held. Not in `policy-log.jsonl`: a CLI that predates the
 * `held` outcome reads every row of that file as a policy check (`nextStep`, `policyAction`), so a
 * row of another shape would break its `policy log`. `policy log` reads both files.
 */
export const holdsPath = (dir: string): string => join(dir, 'policy-holds.jsonl')

/** The entries in the file, oldest first. A line that is not a JSON object is skipped. */
export async function readEntries(dir: string): Promise<LogEntry[]> {
  return await readFileEntries(logPath(dir))
}

/** The checks and the held layers, oldest first; a hold follows the checks of the same second. */
export async function readAllEntries(dir: string): Promise<LogEntry[]> {
  const all = [...(await readEntries(dir)), ...(await readFileEntries(holdsPath(dir)))]
  return all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

async function readFileEntries(path: string): Promise<LogEntry[]> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const entries: LogEntry[] = []
  for (const line of text.split('\n')) {
    try {
      const entry: unknown = JSON.parse(line)
      if (typeof entry === 'object' && entry !== null) entries.push(entry as LogEntry)
    } catch {
      // A torn or foreign line is not an entry.
    }
  }
  return entries
}

/**
 * Append one entry under `policy-log.lock`, the way the CI ledger is written: the file is replaced
 * atomically (a private temporary file, then rename), so a reader never sees half an entry. The file
 * is trimmed to the newest `MAX_ENTRIES` lines.
 */
export async function appendEntry(dir: string, entry: LogEntry): Promise<void> {
  await appendTo(dir, logPath(dir), entry)
}

async function appendTo(dir: string, path: string, entry: LogEntry): Promise<void> {
  await mkdir(dir, { recursive: true })
  await withLock(join(dir, 'policy-log.lock'), async () => {
    const kept = (await readFileEntries(path)).concat(entry).slice(-MAX_ENTRIES)
    const temporary = join(dir, `.policy-log.${randomUUID()}.jsonl`)
    await writeFile(temporary, kept.map((e) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 })
    await rename(temporary, path)
  })
}

/**
 * Log one check. A failure to write never changes the check's result or exit code: it is a warning.
 */
export async function logCheck(
  dir: string,
  check: PullCheckResult,
  source: LogSource,
  at: string,
  warn: (text: string) => void,
  recorded?: boolean,
): Promise<void> {
  try {
    await appendEntry(dir, buildEntry(check, source, at, recorded))
  } catch (error) {
    warn(`supervisor: policy log not written to ${logPath(dir)}: ${(error as Error).message}\n`)
  }
}

/** Log a layer `merge-stack` held, with the reason; a failure to write is a warning, as for a check. */
export async function logHold(
  dir: string,
  pr: string,
  head: string,
  at: string,
  reason: string,
  warn: (text: string) => void,
): Promise<void> {
  try {
    await appendTo(dir, holdsPath(dir), buildHoldEntry(pr, head, at, reason))
  } catch (error) {
    warn(`supervisor: policy log not written to ${holdsPath(dir)}: ${(error as Error).message}\n`)
  }
}

/** The state directory of the supervisor config, or undefined when there is no usable config. */
export async function configuredStateDir(
  env: Record<string, string | undefined>,
  cwd: string,
): Promise<string | undefined> {
  try {
    return (await loadConfig(env, cwd)).config.stateDir
  } catch {
    return undefined
  }
}

/** Where state commands, which have no stderr of their own, send a warning. */
export function warnOnStderr(text: string): void {
  process.stderr.write(text)
}
