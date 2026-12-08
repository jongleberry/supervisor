import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withLock } from '../state/lock.js'

/** The `job` of a row that stands for every job of a successful run attempt. */
export const ALL_JOBS = '*'
/** Rows kept at most: the oldest go first, so the file stays bounded however busy CI is. */
export const MAX_ROWS = 50_000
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
  /** True when older runs than the page cap let the scan read were left out. */
  truncated: boolean
  /** Workflow file name to workflow name, as the run listing shows them. */
  workflows: Record<string, string>
}

export interface Ledger {
  version: 1
  relayCursor: string | null
  scans: Record<string, RepoScan>
  rows: LedgerRow[]
}

export class LedgerError extends Error {}

export const emptyLedger = (): Ledger => ({ version: 1, relayCursor: null, scans: {}, rows: [] })

export const ledgerPath = (dir: string): string => join(dir, 'ci-ledger.json')

export async function readLedger(dir: string): Promise<Ledger> {
  let text: string
  try {
    text = await readFile(ledgerPath(dir), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyLedger()
    throw error
  }
  let value: Partial<Ledger> | null
  try {
    value = JSON.parse(text) as Partial<Ledger> | null
  } catch {
    value = null
  }
  if (value?.version !== 1 || !Array.isArray(value.rows) || typeof value.scans !== 'object') {
    throw new LedgerError(`${ledgerPath(dir)} is not a CI ledger; move it aside to start over`)
  }
  return { ...emptyLedger(), ...value }
}

export const keyOf = (row: Pick<LedgerRow, 'repository' | 'runId' | 'runAttempt' | 'job'>) =>
  `${row.repository}\t${row.runId}\t${row.runAttempt}\t${row.job}`

export const attemptKey = (repository: string, runId: number, attempt: number) =>
  `${repository}\t${runId}\t${attempt}`

/** Every `(repository, run, attempt)` that has at least one row. */
export function seenAttempts(ledger: Ledger): Set<string> {
  return new Set(ledger.rows.map((row) => attemptKey(row.repository, row.runId, row.runAttempt)))
}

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

/** Drop rows older than the retention window, then the oldest beyond `MAX_ROWS`. */
export function prune(ledger: Ledger, now: Date, retentionDays: number): void {
  const oldest = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()
  const kept = ledger.rows.filter((row) => row.completedAt >= oldest)
  kept.sort((a, b) => a.completedAt.localeCompare(b.completedAt))
  ledger.rows = kept.slice(-MAX_ROWS)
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
 * Read, change, prune and atomically replace the ledger under a lock. The change runs inside the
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
    prune(ledger, now, retentionDays)
    const temporary = join(dir, `.ci-ledger.${randomUUID()}.json`)
    await writeFile(temporary, JSON.stringify(ledger), { mode: 0o600 })
    await rename(temporary, ledgerPath(dir))
    return result
  })
}
