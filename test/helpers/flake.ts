import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import { scanRepository } from '../../src/ci/scan.js'
import type { CliIo } from '../../src/cli/run.js'
import { makeLoop } from './loop.js'
import type { ProcessResult, RunProcess } from '../../src/state/process.js'

export interface FakeRun {
  id: number
  at: string
  attempt?: number
  /** The run's event and head repository, when not a push or merge_group run of `o/r`. */
  event?: string
  repo?: string
  sha?: string
  /** The target job's conclusion in the latest attempt; undefined means the job did not run. */
  job?: string | null | undefined
  /** The target job's conclusion in each earlier attempt, oldest first. */
  earlier?: Array<{ job?: string; sha?: string; jobs?: Record<string, string> }>
  /** Every job's conclusion in the latest attempt, for discovery. */
  jobs?: Record<string, string>
  /** The workflow path the listing shows, such as `.github/workflows/ci.yml@main`. */
  path?: string
  /** The run's own conclusion; derived from its jobs when absent. */
  conclusion?: string
}

export interface FakeHistory {
  main: FakeRun[]
  queue?: FakeRun[]
  /** Fail every call whose endpoint contains this text. */
  failOn?: string
  /** The default branch read prints empty (plain text, as real gh prints it). */
  branch?: string
  /** Core calls the rate limit reports as left; default 5000. */
  remaining?: number
}

export const SHA = 'a'.repeat(40)
const PER_PAGE = 100

function ok(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '' }
}

function lines(rows: unknown[]): ProcessResult {
  return ok(rows.map((row) => JSON.stringify(row)).join('\n'))
}

function conclusionOf(item: FakeRun): string {
  const all = [item.job, ...Object.values(item.jobs ?? {})]
  if (all.some((job) => job === 'failure' || job === 'timed_out')) return 'failure'
  return all.includes('cancelled') ? 'cancelled' : 'success'
}

/** The jobs of one attempt as `gh` prints them: the target job `test`, then the named jobs. */
function attemptJobs(job: string | null | undefined, named: Record<string, string> | undefined) {
  const all: Record<string, string | null | undefined> = { ...named }
  if (job !== undefined) all.test = job
  return Object.entries(all).map(([name, value]) => ({
    name,
    conclusion: value === 'null' ? null : value,
  }))
}

/** Answers the `gh api` reads of `supervisor ci scan` from a run history; records each call. */
export function fakeGh(history: FakeHistory) {
  const calls: string[][] = []
  const all = [...history.main, ...(history.queue ?? [])]
  const run = vi.fn<RunProcess>(async (_command, args) => {
    calls.push(args)
    const endpoint = args.find((arg) => arg.startsWith('repos/')) ?? args[1] ?? ''
    if (history.failOn !== undefined && endpoint.includes(history.failOn)) {
      return { code: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway' }
    }
    if (endpoint === 'rate_limit') return ok(`${history.remaining ?? 5000}\n`)
    if (endpoint === 'repos/o/r') return history.branch === '' ? ok('\n') : ok('main\n')
    const listing = /\/actions\/runs\?(.*?)&status=completed&created=.*&per_page=100&page=(\d+)/
    const listed = listing.exec(endpoint)
    if (listed) {
      const queued = listed[1] === 'event=merge_group'
      const source = queued ? (history.queue ?? []) : history.main
      const page = Number(listed[2])
      const slice = source.slice((page - 1) * PER_PAGE, page * PER_PAGE)
      return lines(
        slice.map((item) => ({
          id: item.id,
          head_sha: item.sha ?? SHA,
          run_attempt: item.attempt ?? 1,
          event: item.event ?? (queued ? 'merge_group' : 'push'),
          conclusion: item.conclusion ?? conclusionOf(item),
          branch: queued ? 'gh-readonly-queue/main/pr-1-abc' : 'main',
          name: 'CI',
          path: item.path ?? '.github/workflows/ci.yml',
          repo: item.repo ?? 'o/r',
          created: item.at,
          updated: item.at,
        })),
      )
    }
    const jobs = /runs\/(\d+)\/attempts\/(\d+)\/jobs\?/.exec(endpoint)
    const item = all.find((candidate) => candidate.id === Number(jobs?.[1]))
    if (!jobs || !item) return { code: 1, stdout: '', stderr: `unexpected ${endpoint}` }
    const latest = Number(jobs[2]) === (item.attempt ?? 1)
    const earlier = item.earlier?.[Number(jobs[2]) - 1]
    const sha = (latest ? item.sha : earlier?.sha) ?? item.sha ?? SHA
    const named = latest
      ? attemptJobs(item.job, item.jobs)
      : attemptJobs(earlier?.job, earlier?.jobs)
    return lines(named.map((job) => ({ ...job, head_sha: sha, completed: item.at })))
  })
  return { run, calls }
}

/** An io whose config names a fresh state directory; clean up with `cleanupLoops`. */
export async function flakeIo(history: FakeHistory, env: Record<string, string | undefined> = {}) {
  const out: string[] = []
  const err: string[] = []
  const gh = fakeGh(history)
  const loop = await makeLoop()
  const io: CliIo = {
    env: { ...loop.env, ...env },
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    startMcp: vi.fn(async () => undefined),
    runProcess: gh.run,
    shepherdStatus: vi.fn(),
    now: () => new Date('2026-11-02T00:00:00Z'),
  }
  return { io, gh, loop, stdout: () => out.join(''), stderr: () => err.join('') }
}

/** Scan the history into a fresh ledger; the ledger and the scan result. */
export async function scanned(history: FakeHistory, floor = 1000) {
  const dir = await mkdtemp(join(tmpdir(), 'ci-ledger-'))
  tempDirs.push(dir)
  const gh = fakeGh(history)
  const { scan, ledger } = await scanRepository({
    dir,
    repository: 'o/r',
    run: gh.run,
    now: new Date('2026-11-02T00:00:00Z'),
    retentionDays: 14,
    floor,
  })
  return { dir, gh, scan, ledger }
}

const tempDirs: string[] = []

export async function cleanupScans(): Promise<void> {
  while (tempDirs.length > 0) await rm(tempDirs.pop()!, { recursive: true, force: true })
}

/** `count` runs, newest first, ids descending from `top`, all green unless `job` says otherwise. */
export function runs(count: number, top: number, job = 'success', stepMs = 3_600_000): FakeRun[] {
  return Array.from({ length: count }, (_, i) => ({
    id: top - i,
    at: new Date(Date.UTC(2026, 10, 1) - i * stepMs).toISOString(),
    job,
  }))
}
