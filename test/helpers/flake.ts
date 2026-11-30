import { vi } from 'vitest'
import type { CliIo } from '../../src/cli/run.js'
import type { ProcessResult, RunProcess } from '../../src/state/process.js'

export interface FakeRun {
  id: number
  at: string
  attempt?: number
  sha?: string
  /** The target job's conclusion in the latest attempt; undefined means the job did not run. */
  job?: string | null | undefined
  /** The target job's conclusion in each earlier attempt, oldest first. */
  earlier?: Array<{ job: string; sha?: string }>
}

export interface FakeHistory {
  main: FakeRun[]
  queue?: FakeRun[]
  /** Fail every call whose endpoint contains this text. */
  failOn?: string
  /** The default branch read prints empty (plain text, as real gh prints it). */
  branch?: string
  /** Jobs are listed only on a later page: found only when the read paginates. */
  jobsOnLaterPage?: boolean
}

export const SHA = 'a'.repeat(40)
const PER_PAGE = 50

function ok(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '' }
}

function lines(rows: unknown[]): ProcessResult {
  return ok(rows.map((row) => JSON.stringify(row)).join('\n'))
}

function jobLine(conclusion: string | null | undefined, sha: string): ProcessResult {
  if (conclusion === undefined) return ok('')
  return lines([{ conclusion, head_sha: sha }])
}

/** Answers the `gh api` reads of `supervisor flake status` from a run history; records each call. */
export function fakeGh(history: FakeHistory) {
  const calls: string[][] = []
  const all = [...history.main, ...(history.queue ?? [])]
  const run = vi.fn<RunProcess>(async (_command, args) => {
    calls.push(args)
    const endpoint = args.find((arg) => arg.startsWith('repos/')) ?? ''
    if (history.failOn !== undefined && endpoint.includes(history.failOn)) {
      return { code: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway' }
    }
    if (endpoint === 'repos/o/r') return history.branch === '' ? ok('\n') : ok('main\n')
    const listing = /\/workflows\/ci\.yml\/runs\?(.*?)&status=completed&per_page=50&page=(\d+)/
    const listed = listing.exec(endpoint)
    if (listed) {
      const source = listed[1] === 'event=merge_group' ? (history.queue ?? []) : history.main
      const page = Number(listed[2])
      const slice = source.slice((page - 1) * PER_PAGE, page * PER_PAGE)
      return lines(
        slice.map((item) => ({
          id: item.id,
          head_sha: item.sha ?? SHA,
          run_attempt: item.attempt ?? 1,
          status: 'completed',
          at: item.at,
        })),
      )
    }
    const jobs = /runs\/(\d+)(?:\/attempts\/(\d+))?\/jobs\?/.exec(endpoint)
    if (history.jobsOnLaterPage && jobs && !args.includes('--paginate')) return ok('')
    const item = all.find((candidate) => candidate.id === Number(jobs?.[1]))
    if (!jobs || !item) return { code: 1, stdout: '', stderr: `unexpected ${endpoint}` }
    if (jobs[2] === undefined) return jobLine(item.job, item.sha ?? SHA)
    const earlier = item.earlier?.[Number(jobs[2]) - 1]
    return jobLine(earlier?.job, earlier?.sha ?? item.sha ?? SHA)
  })
  return { run, calls }
}

export function flakeIo(
  history: FakeHistory,
  env: Record<string, string | undefined> = { SUPERVISOR_CONFIG: '/nonexistent/supervisor.json' },
) {
  const out: string[] = []
  const err: string[] = []
  const gh = fakeGh(history)
  const io: CliIo = {
    env,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    startMcp: vi.fn(async () => undefined),
    runProcess: gh.run,
    shepherdStatus: vi.fn(),
    now: () => new Date(0),
  }
  return { io, gh, stdout: () => out.join(''), stderr: () => err.join('') }
}

/** `count` runs, newest first, ids descending from `top`, all green unless `job` says otherwise. */
export function runs(count: number, top: number, job = 'success'): FakeRun[] {
  return Array.from({ length: count }, (_, i) => ({
    id: top - i,
    at: new Date(Date.UTC(2026, 10, 1) - i * 3_600_000).toISOString(),
    job,
  }))
}
