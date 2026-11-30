import type { RunProcess } from '../state/process.js'
import {
  defaultBranch,
  listRuns,
  MAX_RUNS,
  readJob,
  type JobResult,
  type WorkflowRun,
} from './fetch.js'

export interface FlakeQuery {
  repository: string
  workflow: string
  job: string
  /** Green runs since the last occurrence at which the flake issue may close. */
  threshold: number
  /** Run ids the caller found to coincide with a provider outage; they are left out entirely. */
  exclude: number[]
}

export type OccurrenceKind = 'failure' | 'pass-on-retry'

export interface Occurrence {
  runId: number
  at: string
  kind: OccurrenceKind
}

export interface FlakeStatus {
  repository: string
  workflow: string
  job: string
  /** The newest occurrence of either kind, or null when none is in the runs read. */
  lastFailure: Occurrence | null
  /** `lastFailure.at`, or null: compare it with a fix PR's merge time. */
  lastFailureAt: string | null
  greenRunsSince: number
  threshold: number
  closable: boolean
  /** Every pass-on-retry in the runs read, newest first. */
  passOnRetry: Occurrence[]
  /** The excluded run ids that were in the runs read. */
  excluded: number[]
  runsRead: number
  /** True when older runs exist than the cap let this read: the window is a lower bound. */
  truncated: boolean
}

const FAILED = new Set(['failure', 'timed_out'])

export function failed(job: JobResult | undefined): boolean {
  return FAILED.has(job?.conclusion ?? '')
}

/** How one run counts toward the job: a green run, an occurrence, or nothing. */
async function classify(
  run: RunProcess,
  repository: string,
  job: string,
  item: WorkflowRun,
): Promise<'green' | OccurrenceKind | 'none'> {
  const base = `repos/${repository}/actions/runs/${item.id}`
  const latest = await readJob(run, `${base}/jobs`, job)
  if (failed(latest)) return 'failure'
  if (latest?.conclusion !== 'success') return 'none'
  // A pass after an earlier failed attempt of the same commit passed on retry.
  for (let attempt = 1; attempt < item.attempt; attempt++) {
    const earlier = await readJob(run, `${base}/attempts/${attempt}/jobs`, job)
    if (failed(earlier) && earlier?.headSha === latest.headSha) return 'pass-on-retry'
  }
  return 'green'
}

/** Runs of the workflow on the default branch and in the merge queue, newest first, capped. */
export async function recentRuns(
  run: RunProcess,
  query: Pick<FlakeQuery, 'repository' | 'workflow'>,
) {
  const branch = await defaultBranch(run, query.repository)
  const filters = [`branch=${encodeURIComponent(branch)}`, 'event=merge_group']
  const sources = []
  for (const filter of filters) {
    sources.push(await listRuns(run, query.repository, query.workflow, filter))
  }
  const byId = new Map(sources.flatMap((source) => source.runs).map((item) => [item.id, item]))
  const all = [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  return {
    runs: all.slice(0, MAX_RUNS),
    truncated: all.length > MAX_RUNS || sources.some((source) => source.more),
  }
}

/** Flake status of one job, computed live from run history; nothing is stored. */
export async function flakeStatus(run: RunProcess, query: FlakeQuery): Promise<FlakeStatus> {
  const { runs, truncated } = await recentRuns(run, query)
  const skip = new Set(query.exclude)
  const excluded = runs.filter((item) => skip.has(item.id)).map((item) => item.id)
  const counted = runs.filter((item) => !skip.has(item.id))
  const passOnRetry: Occurrence[] = []
  let lastFailure: Occurrence | null = null
  let greenRunsSince = 0
  for (const item of counted) {
    const outcome = await classify(run, query.repository, query.job, item)
    if (outcome === 'green' && lastFailure === null) greenRunsSince++
    if (outcome === 'failure' || outcome === 'pass-on-retry') {
      const occurrence = { runId: item.id, at: item.startedAt, kind: outcome }
      lastFailure ??= occurrence
      if (outcome === 'pass-on-retry') passOnRetry.push(occurrence)
    }
  }
  return {
    repository: query.repository,
    workflow: query.workflow,
    job: query.job,
    lastFailure,
    lastFailureAt: lastFailure?.at ?? null,
    greenRunsSince,
    threshold: query.threshold,
    closable: greenRunsSince >= query.threshold,
    passOnRetry,
    excluded,
    runsRead: counted.length,
    truncated,
  }
}
