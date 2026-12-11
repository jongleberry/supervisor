import { vi } from 'vitest'
import { runCli, type CliIo } from '../../src/cli/run.js'
import { flakeIo, type FakeRun } from './flake.js'
import type { ProcessResult, RunProcess } from '../../src/state/process.js'

export interface FakeIssue {
  number: number
  created: string
  body?: string | undefined
  /** The author's association; default OWNER. */
  assoc?: string
  /** Comments as GitHub lists them: created time and text. */
  comments?: Array<{ created: string; body: string; assoc?: string }>
}

const ok = (rows: unknown[]): ProcessResult => ({
  code: 0,
  stdout: rows.map((row) => JSON.stringify(row)).join('\n'),
  stderr: '',
})

/**
 * Answers the issue search and the comment reads of `supervisor ci miss-rate` from `issues`, which
 * stand for every issue the repository has, closed ones included (the search names no state), and
 * hands every other call to the CI fake. `searches` and `reads` record the endpoints called.
 */
export function withIssues(io: CliIo, issues: FakeIssue[], incomplete = false) {
  const searches: string[] = []
  const reads: string[] = []
  const inner = io.runProcess
  const run = vi.fn<RunProcess>(async (command, args, options) => {
    const endpoint = args.find((arg) => arg.startsWith('search/') || arg.includes('/issues/'))
    if (endpoint?.startsWith('search/')) {
      searches.push(decodeURIComponent(endpoint))
      const page = Number(/&page=(\d+)/.exec(endpoint)![1])
      const slice = issues.slice((page - 1) * 100, page * 100)
      const items = slice.map(({ number, created, body, assoc }) => ({
        number,
        created,
        assoc: assoc ?? 'OWNER',
        body: body ?? '',
      }))
      return ok([{ incomplete, items }])
    }
    if (endpoint !== undefined) {
      reads.push(endpoint)
      const number = Number(/issues\/(\d+)\/comments/.exec(endpoint)![1])
      const comments = issues.find((issue) => issue.number === number)!.comments ?? []
      return ok(comments.map((comment) => ({ assoc: 'OWNER', ...comment })))
    }
    return await inner!(command, args, options)
  })
  return { io: { ...io, runProcess: run }, searches, reads }
}

export const many = (count: number, make: (number: number) => FakeIssue) =>
  Array.from({ length: count }, (_, i) => make(i + 1))

export const ARGV = [
  'ci',
  'miss-rate',
  'o/r',
  '--start',
  '2026-10-26',
  '--end',
  '2026-11-01',
  '--json',
]

/** A failure on 28 October that later runs cleared, then green runs on 30 and 31 October. */
export const CLEARED: FakeRun[] = [
  { id: 13, at: '2026-10-31T10:00:00Z', job: 'success' },
  { id: 12, at: '2026-10-30T10:00:00Z', job: 'success' },
  { id: 11, at: '2026-10-28T10:00:00Z', job: 'failure' },
  { id: 10, at: '2026-10-20T10:00:00Z', job: 'failure' },
]

/** The coordinating issue of run 11: closed since, with its verdict in a comment. */
export const CLOSED: FakeIssue = {
  number: 7,
  created: '2026-10-28T11:00:00Z',
  body: 'Failing test file: a.test.ts',
  comments: [
    {
      created: '2026-10-28T12:00:00Z',
      body: 'Root cause found.\nTest-plan verdict: missed - the plan left it out',
    },
    { created: '2026-10-29T09:00:00Z', body: 'Fix merged; closing.' },
  ],
}

/** Run `supervisor ci miss-rate` over a CI history and the repository's issues. */
export async function report(
  runs: FakeRun[],
  issues: FakeIssue[],
  options: { remaining?: number; argv?: string[] } = {},
) {
  const t = await flakeIo({
    main: runs,
    ...(options.remaining ? { remaining: options.remaining } : {}),
  })
  const wrapped = withIssues(t.io, issues)
  const code = await runCli(options.argv ?? ARGV, wrapped.io)
  return { code, t, wrapped, out: code === 0 ? JSON.parse(t.stdout()) : null }
}
