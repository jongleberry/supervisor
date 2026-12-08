import type { RunProcess } from '../state/process.js'
import {
  addRows,
  ALL_JOBS,
  attemptKey,
  readLedger,
  seenAttempts,
  updateLedger,
  type LedgerRow,
} from './ledger.js'
import { coreRemaining, defaultBranch, listRuns, readAttemptJobs, type ListedRun } from './rest.js'

/** A scan re-lists this far before its cursor, so a run that was still going last time is found. */
const OVERLAP_MS = 6 * 3_600_000
/** Job reads in one scan; what is left waits for the next one. */
export const MAX_JOB_READS = 100

export interface ScanOptions {
  dir: string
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

/**
 * The sweep backstop of the CI ledger. Reads `gh api rate_limit` (free) first and holds below the
 * floor. Otherwise lists completed runs of the default branch and the merge queue created since
 * its own cursor. A first-attempt `success` run is recorded green from the listing alone; every
 * other run has the jobs of each of its attempts that the ledger lacks read once. Run attempts
 * the relay already filled are skipped.
 */
export async function scanRepository(options: ScanOptions): Promise<ScanResult> {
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
  if (result.held) return result

  const ledger = await readLedger(dir)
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
  result.truncated = sources.some((source) => source.more)

  const seen = seenAttempts(ledger)
  const budget = Math.min(MAX_JOB_READS, remaining - floor)
  const rows: LedgerRow[] = []
  const workflows: Record<string, string> = { ...previous?.workflows }
  let cursor = previous?.cursor ?? since
  for (const item of listed) {
    workflows[item.file] = item.workflow
    if (!seen.has(attemptKey(repository, item.id, item.attempt))) {
      const names = item.conclusion !== 'success' || item.attempt > 1
      const attempts = Array.from({ length: item.attempt }, (_, i) => i + 1).filter(
        (attempt) => !seen.has(attemptKey(repository, item.id, attempt)),
      )
      if (!names) {
        rows.push(rowOf(item, { repository }))
        result.greenFromListing++
      } else if (result.jobReads > 0 && result.jobReads + attempts.length > budget) {
        result.deferred = true
        break
      } else {
        for (const attempt of attempts) {
          result.jobReads++
          for (const job of await readAttemptJobs(run, repository, item.id, attempt)) {
            const { name, ...rest } = job
            rows.push(rowOf(item, { repository, job: name, runAttempt: attempt, ...rest }))
          }
        }
      }
    }
    if (item.createdAt > cursor) cursor = item.createdAt
  }
  result.rowsAdded = await updateLedger(dir, now, options.retentionDays, (current) => {
    current.scans[repository] = { cursor, branch, truncated: result.truncated, workflows }
    return addRows(current, rows)
  })
  return result
}
