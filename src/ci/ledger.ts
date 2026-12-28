import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withLock } from '../state/lock.js'
import { compactGreen } from './compact.js'

/** Rows kept at most: the oldest go first, so the file stays bounded however busy CI is. */
export const MAX_ROWS = 150_000
const TARGET_ROWS = 50_000
/** Cover a 7-day miss-rate period, a day of lag and the day the pass runs. */
const EVICTION_FLOOR_DAYS = 9
/** GitHub allows a re-run of a workflow run this many days after the run. */
export const RERUN_LIMIT_DAYS = 30
/** GitHub cancels a workflow run after this many days, waiting and approval time included. */
export const RUN_LIMIT_DAYS = 35
/** Days after a gap's boundary until no run it left out can still be inside retention. */
export const gapDays = (retentionDays: number): number =>
  RERUN_LIMIT_DAYS + RUN_LIMIT_DAYS + retentionDays
const MERGE_QUEUE = 'gh-readonly-queue/'
/** Default branch names assumed for a repository no scan has named the default branch of. */
const GUESSED_BRANCHES = new Set(['main', 'master'])

/** A job outcome, keyed by `(repository, runId, runAttempt, job)`. */
export interface LedgerRow {
  repository: string
  workflow: string
  job: string
  runId: number
  runAttempt: number
  headSha: string
  branch: string
  conclusion: string
  completedAt: string
}

/** What the last REST scan of one repository left behind. */
export interface RepoScan {
  /** Creation time of the newest run the scan finished with; the next scan resumes near it. */
  cursor: string
  branch: string
  /** True while runs the page cap left out may still be inside the retention window. */
  truncated: boolean
  /** Creation time of the oldest run a capped scan listed: older runs than this were left out. */
  incompleteBefore?: string | undefined
  /** Workflow file name to workflow name, as the run listing shows them. */
  workflows: Record<string, string>
  /** `runId:attempt` of each run attempt this scan has read; it never reads one twice. */
  scannedAttempts: string[]
}

export interface Ledger {
  /** 2 since the gap gate; an older supervisor refuses a file with any other version than 1. */
  version: 2
  /** When a version 1 file was first saved as version 2; the gate runs one gap window from it. */
  upgradedAt?: string | undefined
  /** Set on read for a file saved as version 1; never written. */
  legacy?: boolean | undefined
  relayCursor: string | null
  /** Per lowercased repository, completion time of the newest run the row cap evicted: a period reaching it may be missing runs. */
  evictedThrough?: Record<string, string> | undefined
  scans: Record<string, RepoScan>
  rows: LedgerRow[]
}

export class LedgerError extends Error {}

export const emptyLedger = (): Ledger => ({ version: 2, relayCursor: null, scans: {}, rows: [] })

export const ledgerPath = (dir: string): string => join(dir, 'ci-ledger.json')

export async function readLedger(dir: string): Promise<Ledger> {
  let text: string
  try {
    text = await readFile(ledgerPath(dir), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyLedger()
    throw error
  }
  return parseLedger(text, ledgerPath(dir))
}

export function parseLedger(text: string, path: string): Ledger {
  let value: Partial<Ledger> | null
  try {
    value = JSON.parse(text) as Partial<Ledger> | null
  } catch {
    value = null
  }
  const version = value?.version as number | undefined
  if (
    (version !== 1 && version !== 2) ||
    !Array.isArray(value?.rows) ||
    typeof value?.scans !== 'object'
  ) {
    throw new LedgerError(`${path} is not a CI ledger; move it aside to start over`)
  }
  return { ...emptyLedger(), ...value, version: 2, legacy: version === 1 ? true : undefined }
}

/**
 * Why a ledger cannot yet vouch that no failure is missing, or null. A version 1 ledger was last
 * written by a scanner that could clear a gap under a shorter cutoff than today's and leave no
 * boundary behind, so its history is possibly incomplete until one full gap window has passed
 * since the first write after the upgrade (`upgradedAt`), measured with the current retention.
 */
export function ledgerGate(ledger: Ledger, now: Date, retentionDays: number): string | null {
  const until =
    ledger.upgradedAt === undefined
      ? undefined
      : new Date(Date.parse(ledger.upgradedAt) + gapDays(retentionDays) * 86_400_000).toISOString()
  if (ledger.legacy !== true && (until ?? '') <= now.toISOString()) return null
  return `the ledger predates the gap marker, so a gap an older scanner cleared may hide a failure until ${until ?? 'one gap window after its first scan'}`
}

export const keyOf = (row: Pick<LedgerRow, 'repository' | 'runId' | 'runAttempt' | 'job'>) =>
  `${row.repository}\t${row.runId}\t${row.runAttempt}\t${row.job}`

/** Add the rows whose key is new; a completed attempt never changes, so the first row wins. */
export function addRows(ledger: Ledger, rows: LedgerRow[]): number {
  const known = new Set(ledger.rows.map(keyOf))
  let added = 0
  for (const row of rows) {
    if (known.has(keyOf(row))) continue
    known.add(keyOf(row))
    ledger.rows.push(row)
    added++
  }
  return added
}

/**
 * After retention, prune toward TARGET_ROWS unless only recent runs remain above that target.
 * A run is kept or dropped with all its attempts: dropping only a failed attempt would leave its
 * retry looking like a clean pass.
 */
export function prune(ledger: Ledger, now: Date, retentionDays: number): void {
  const oldest = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()
  const runs = new Map<string, { newest: string; rows: LedgerRow[] }>()
  for (const row of ledger.rows) {
    const key = `${row.repository}\t${row.runId}`
    const run = runs.get(key) ?? { newest: row.completedAt, rows: [] }
    run.rows.push(row)
    if (row.completedAt > run.newest) run.newest = row.completedAt
    runs.set(key, run)
  }
  const ordered = [...runs.values()]
    .filter((run) => run.newest >= oldest)
    .sort((a, b) => a.newest.localeCompare(b.newest))
  let total = ordered.reduce((sum, run) => sum + run.rows.length, 0)
  let first = 0
  const floor = new Date(now.getTime() - EVICTION_FLOOR_DAYS * 86_400_000).toISOString()
  while (total > TARGET_ROWS) {
    if (total <= MAX_ROWS && ordered[first]!.newest >= floor) break
    const dropped = ordered[first++]!
    total -= dropped.rows.length
    const repository = dropped.rows[0]!.repository.toLowerCase()
    const evicted = (ledger.evictedThrough ??= {})
    if (evicted[repository] === undefined || dropped.newest > evicted[repository]) {
      evicted[repository] = dropped.newest
    }
  }
  ledger.rows = ordered.slice(first).flatMap((run) => run.rows)
}

/**
 * True for a branch the flake status counts: the repository's default branch or a merge queue
 * branch. A repository with no scan yet has no known default branch, so `main` and `master` pass.
 */
export function tracked(ledger: Ledger, repository: string, branch: string): boolean {
  const known = ledger.scans[repository]?.branch
  if (branch.startsWith(MERGE_QUEUE)) return true
  return known === undefined ? GUESSED_BRANCHES.has(branch) : branch === known
}

/**
 * Read, change, compact, prune and atomically replace the ledger under a lock. The change runs inside the
 * lock, so keep it to memory work: do REST reads and relay polls before calling this.
 */
export async function updateLedger<T>(
  dir: string,
  now: Date,
  retentionDays: number,
  change: (ledger: Ledger) => T,
): Promise<T> {
  await mkdir(dir, { recursive: true })
  return await withLock(join(dir, 'ci-ledger.lock'), async () => {
    const ledger = await readLedger(dir)
    const result = change(ledger)
    compactGreen(ledger)
    prune(ledger, now, retentionDays)
    if (ledger.legacy === true) {
      ledger.upgradedAt = now.toISOString()
    }
    delete ledger.legacy
    const temporary = join(dir, `.ci-ledger.${randomUUID()}.json`)
    await writeFile(temporary, JSON.stringify(ledger), { mode: 0o600 })
    await rename(temporary, ledgerPath(dir))
    return result
  })
}
