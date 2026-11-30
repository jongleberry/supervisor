import type { RunProcess } from '../state/process.js'
import { readJobs } from './fetch.js'
import { failed, recentRuns, type Occurrence } from './status.js'

export interface RetryQuery {
  repository: string
  workflow: string
  /** Run ids the caller found to coincide with a provider outage; they are left out entirely. */
  exclude: number[]
}

export interface RetryDiscovery {
  repository: string
  workflow: string
  /** Each job with a pass-on-retry in the runs read, by name, with its occurrences newest first. */
  jobs: Array<{ job: string; passOnRetry: Occurrence[] }>
  excluded: number[]
  runsRead: number
  truncated: boolean
}

/**
 * Every job of a workflow that passed on retry in the capped window of runs, so a flake that
 * never ejected a PR is found. A first attempt cannot be a retry, so only re-run runs are read:
 * one jobs read for the latest attempt, and one for each earlier attempt. Says nothing about closing.
 */
export async function discoverRetries(run: RunProcess, query: RetryQuery): Promise<RetryDiscovery> {
  const { runs, truncated } = await recentRuns(run, query)
  const skip = new Set(query.exclude)
  const excluded = runs.filter((item) => skip.has(item.id)).map((item) => item.id)
  const counted = runs.filter((item) => !skip.has(item.id))
  const found = new Map<string, Occurrence[]>()
  for (const item of counted.filter((candidate) => candidate.attempt > 1)) {
    const base = `repos/${query.repository}/actions/runs/${item.id}`
    const passed = (await readJobs(run, `${base}/jobs`)).filter(
      (job) => job.conclusion === 'success',
    )
    const pending = new Map(passed.map((job) => [job.name, job.headSha]))
    for (let attempt = 1; attempt < item.attempt && pending.size > 0; attempt++) {
      for (const earlier of await readJobs(run, `${base}/attempts/${attempt}/jobs`)) {
        if (!failed(earlier) || pending.get(earlier.name) !== earlier.headSha) continue
        pending.delete(earlier.name)
        const list = found.get(earlier.name) ?? []
        list.push({ runId: item.id, at: item.startedAt, kind: 'pass-on-retry' })
        found.set(earlier.name, list)
      }
    }
  }
  const jobs = [...found].sort(([a], [b]) => a.localeCompare(b))
  return {
    repository: query.repository,
    workflow: query.workflow,
    jobs: jobs.map(([job, passOnRetry]) => ({ job, passOnRetry })),
    excluded,
    runsRead: counted.length,
    truncated,
  }
}
