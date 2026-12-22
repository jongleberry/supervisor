import { ALL_JOBS } from '../ci/compact.js'
import type { Ledger } from '../ci/ledger.js'
import { failed } from '../ci/runs.js'
import { countedRuns, type FlakeQuery, type Occurrence } from './status.js'

export type RetryQuery = Pick<FlakeQuery, 'repository' | 'workflow' | 'exclude'>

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
 * Every job of a workflow that passed on retry in the ledger, so a flake that never ejected a PR
 * is found. A first attempt cannot be a retry, so only re-run runs are looked at. Says nothing
 * about closing.
 */
export function discoverRetries(ledger: Ledger, query: RetryQuery): RetryDiscovery {
  const { excluded, counted, truncated } = countedRuns(ledger, query)
  const found = new Map<string, Occurrence[]>()
  for (const item of counted.filter((candidate) => candidate.latest > 1)) {
    const passed = new Map(
      item.attempts
        .get(item.latest)!
        .filter((row) => row.conclusion === 'success' && row.job !== ALL_JOBS)
        .map((row) => [row.job, row.headSha]),
    )
    for (const [attempt, rows] of [...item.attempts].sort(([a], [b]) => b - a)) {
      if (attempt >= item.latest) continue
      for (const earlier of rows.filter((row) => failed(row))) {
        if (passed.get(earlier.job) !== earlier.headSha) continue
        passed.delete(earlier.job)
        const list = found.get(earlier.job) ?? []
        list.push({
          runId: item.runId,
          at: earlier.completedAt,
          kind: 'pass-on-retry',
          headSha: earlier.headSha,
        })
        found.set(earlier.job, list)
      }
    }
  }
  const jobs = [...found].sort(([a], [b]) => a.localeCompare(b))
  return {
    repository: query.repository,
    workflow: query.workflow,
    jobs: jobs.map(([job, passOnRetry]) => ({
      job,
      passOnRetry: passOnRetry.sort((a, b) => b.at.localeCompare(a.at)),
    })),
    excluded,
    runsRead: counted.length,
    truncated,
  }
}
