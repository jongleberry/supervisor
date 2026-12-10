import type { RunProcess } from '../state/process.js'
import {
  addRows,
  ALL_JOBS,
  emptyLedger,
  readLedger,
  updateLedger,
  type Ledger,
  type LedgerRow,
  type RepoScan,
} from './ledger.js'
import { coreRemaining, defaultBranch, listRuns, readAttemptJobs, type ListedRun } from './rest.js'

/** A scan re-lists this far before its cursor, so a run that was still going last time is found. */
const OVERLAP_MS = 6 * 3_600_000
/** GitHub allows a re-run of a workflow run this many days after the run. */
const RERUN_LIMIT_DAYS = 30
/** GitHub cancels a workflow run after this many days, waiting and approval time included. */
const RUN_LIMIT_DAYS = 35
/** Job reads in one scan; what is left waits for the next one. */
export const MAX_JOB_READS = 100
/** Scanned run attempts remembered per repository; the oldest are forgotten first. */
const MAX_SCANNED = 20_000

export interface ScanOptions {
  /** The state directory, or undefined to scan into a ledger kept in memory for this call. */
  dir: string | undefined
  repository: string
  run: RunProcess
  now: Date
  retentionDays: number
  /** Hold the scan when fewer core REST calls than this remain. */
  floor: number
}

export interface ScanResult {
  repository: string
  /** True when the rate limit was under the floor and nothing was read. */
  held: boolean
  remaining: number
  floor: number
  runsListed: number
  /** Runs recorded as all green from the listing alone. */
  greenFromListing: number
  jobReads: number
  rowsAdded: number
  /** True when older runs than the page cap let the scan list were left out. */
  truncated: boolean
  /** True when the job-read budget ran out: the next scan carries on. */
  deferred: boolean
}

const second = (time: Date) => time.toISOString().replace(/\.\d{3}Z$/, 'Z')

function rowOf(item: ListedRun, fields: Partial<LedgerRow>): LedgerRow {
  return {
    repository: '',
    workflow: item.workflow,
    job: ALL_JOBS,
    runId: item.id,
    runAttempt: item.attempt,
    headSha: item.headSha,
    branch: item.branch,
    conclusion: 'success',
    completedAt: item.updatedAt,
    ...fields,
  }
}

/** The boundary a stored scan left open; a scan stored before boundaries existed has its cursor. */
function storedGap(scan: RepoScan): string | undefined {
  return scan.incompleteBefore ?? (scan.truncated ? scan.cursor : undefined)
}

/**
 * The sweep backstop of the CI ledger. Reads `gh api rate_limit` (free) first and holds below the
 * floor. Otherwise lists completed runs of the default branch and the merge queue created since
 * its own cursor. A first-attempt `success` run is recorded green from the listing alone; every
 * other run, and any re-run, has the jobs of each attempt this scan has not read before read once,
 * even when the relay filled some of that attempt's jobs: a relay row for one job says nothing of
 * the others. Row dedupe is per job, so nothing is counted twice. Returns the result and the
 * ledger as it stands afterwards.
 */
export async function scanRepository(
  options: ScanOptions,
): Promise<{ scan: ScanResult; ledger: Ledger }> {
  const { dir, repository, run, now, floor } = options
  const remaining = await coreRemaining(run)
  const result: ScanResult = {
    repository,
    held: remaining < floor,
    remaining,
    floor,
    runsListed: 0,
    greenFromListing: 0,
    jobReads: 0,
    rowsAdded: 0,
    truncated: false,
    deferred: false,
  }
  const memory = emptyLedger()
  const ledger = dir === undefined ? memory : await readLedger(dir)
  if (result.held) return { scan: result, ledger }

  const previous = ledger.scans[repository]
  const branch = await defaultBranch(run, repository)
  const since = second(
    previous === undefined
      ? new Date(now.getTime() - options.retentionDays * 86_400_000)
      : new Date(Date.parse(previous.cursor) - OVERLAP_MS),
  )
  const sources = []
  for (const filter of [`branch=${encodeURIComponent(branch)}`, 'event=merge_group']) {
    sources.push(await listRuns(run, repository, filter, since))
  }
  const byId = new Map(sources.flatMap((source) => source.runs).map((item) => [item.id, item]))
  const listed = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  result.runsListed = listed.length
  // Runs older than the oldest one a full last page reached were left out. That gap stays open,
  // and the answer incomplete, until no omitted run can still be inside the retention window: a
  // later scan that only re-lists the overlap does not read it. Retention is measured by
  // completion, and a run created before the boundary can be re-run up to RERUN_LIMIT_DAYS after
  // it, that retry can run up to RUN_LIMIT_DAYS (whether GitHub counts it from the retry or from
  // the original run, this is an upper bound), and its completion then stays in retention for the
  // retention window. The boundary must be older than all three.
  const days = RERUN_LIMIT_DAYS + RUN_LIMIT_DAYS + options.retentionDays
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString()
  const omitted = sources
    .filter((source) => source.more)
    .map((source) => source.runs.map((item) => item.createdAt).sort()[0] ?? second(now))
  const gap = (stored: RepoScan | undefined, own: string[]) =>
    [...own, ...(stored === undefined ? [] : [storedGap(stored)])]
      .filter((time): time is string => time !== undefined && time >= cutoff)
      .sort()
      .at(-1)
  const mine = gap(previous, omitted)
  result.truncated = mine !== undefined

  const read = new Set(previous?.scannedAttempts ?? [])
  const attemptId = (id: number, attempt: number) => `${id}:${attempt}`
  // Quota to spend on job reads: what is left above the floor after the default branch read and
  // every listing page. Each page of a jobs read is a call too; nothing is read at zero.
  let quotaLeft = remaining - floor - 1 - sources.reduce((sum, source) => sum + source.pages, 0)
  const rows: LedgerRow[] = []
  const workflows: Record<string, string> = { ...previous?.workflows }
  let cursor = previous?.cursor ?? since
  for (const item of listed) {
    workflows[item.file] = item.workflow
    if (!read.has(attemptId(item.id, item.attempt))) {
      const names = item.conclusion !== 'success' || item.attempt > 1
      const attempts = Array.from({ length: item.attempt }, (_, i) => i + 1).filter(
        (attempt) => !read.has(attemptId(item.id, attempt)),
      )
      if (!names) {
        rows.push(rowOf(item, { repository }))
        read.add(attemptId(item.id, item.attempt))
        result.greenFromListing++
      } else if (result.jobReads + attempts.length > MAX_JOB_READS || quotaLeft < attempts.length) {
        result.deferred = true
        break
      } else {
        for (const attempt of attempts) {
          result.jobReads++
          read.add(attemptId(item.id, attempt))
          const { jobs, pages } = await readAttemptJobs(run, repository, item.id, attempt)
          quotaLeft -= pages
          for (const job of jobs) {
            const { name, ...rest } = job
            rows.push(rowOf(item, { repository, job: name, runAttempt: attempt, ...rest }))
          }
        }
      }
    }
    if (item.createdAt > cursor) cursor = item.createdAt
  }
  const commit = (current: Ledger) => {
    const scannedAttempts = [...read].slice(-MAX_SCANNED)
    // A scan that ran meanwhile may have left a gap this one never saw: merge under the lock.
    const incompleteBefore = gap(current.scans[repository], mine === undefined ? [] : [mine])
    result.truncated = incompleteBefore !== undefined
    current.scans[repository] = {
      cursor,
      branch,
      truncated: result.truncated,
      incompleteBefore,
      workflows,
      scannedAttempts,
    }
    return addRows(current, rows)
  }
  result.rowsAdded =
    dir === undefined ? commit(memory) : await updateLedger(dir, now, options.retentionDays, commit)
  return { scan: result, ledger: dir === undefined ? memory : await readLedger(dir) }
}
