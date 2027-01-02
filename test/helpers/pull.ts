import { fileURLToPath } from 'node:url'
import { runCli } from '../../src/cli/run.js'
import type { ShepherdAnswer } from '../../src/policy/facts-readiness.js'
import type { RunProcess } from '../../src/state/process.js'
import { diffReply } from './git-diff.js'
import { done, type CliResult } from './loop.js'

export const REPO = 'example-org/example-repo'
export const HEAD = 'a'.repeat(40)
export const OLD_HEAD = 'b'.repeat(40)

export const policyDir = (name: string) =>
  fileURLToPath(new URL(`../fixtures/policies/${name}`, import.meta.url))

const user = (login: string, type = 'User') => ({ login, type })
export const DEV = user('dev-one')
export const REVIEWER = user('example-reviewer[bot]', 'Bot')
export const NOBODY = { login: null, type: null }

/** What each `gh api` call prints after its jq filter; each list is one JSON value per line. */
export interface GhFixture {
  pull: Record<string, unknown>
  files: unknown[]
  commits: unknown[]
  reviews: unknown[]
  /** The force-pushes of the head, as the timeline filter prints them. */
  forcePushes: Array<{ at: unknown }>
  /** The pull request's unified diff, as the diff checks read it. */
  diff: string
  /** Makes the diff read exit with this code. */
  diffCode?: number
  /** What pr-shepherd's status answers, or the error it throws; the head defaults to HEAD. */
  shepherd: ShepherdAnswer | Error
  teams: Record<string, unknown[]>
  /** Each account's `collaborators/<login>/permission` reply. */
  permissions: Record<string, unknown>
  /** The head the pull request has when it is read again at the end. */
  headAfter: unknown
  /** Whether the repository is archived when the pull request is read again at the end. */
  archivedAfter?: boolean
  /** Raw replies by a substring of the endpoint: stdout, or an exit code. */
  raw: Record<string, string | number>
}

export const file = (filename: string, status = 'modified', previous: string | null = null) => ({
  filename,
  previous,
  status,
})
/** A commit as the commits filter prints it; by default GitHub signed it, as for a Dependabot update. */
export const commit = (
  author: unknown,
  sha = HEAD,
  signature: { committer?: string | null; verified?: boolean | null } = {},
) => ({ sha, author, committer: 'web-flow', verified: true, ...signature })
export const review = (reviewer: unknown, state: string, commitId = HEAD) => ({
  user: reviewer,
  state,
  commit: commitId,
})

/** A diff no check flags. */
export const BENIGN_DIFF = `diff --git a/src/index.ts b/src/index.ts
--- a/src/index.ts
+++ b/src/index.ts
@@ -1 +1 @@
-export const a = 1
+export const a = 2
`

/** A one-file pull request by `dev-one` that the reviewer bot approved and that pr-shepherd would merge. */
export function fixture(overrides: Partial<GhFixture> = {}): GhFixture {
  const files = overrides.files ?? [file('src/index.ts')]
  const commits = overrides.commits ?? [commit(DEV)]
  return {
    files,
    commits,
    reviews: [review(REVIEWER, 'APPROVED')],
    forcePushes: [],
    diff: BENIGN_DIFF,
    shepherd: { action: 'merge', headSha: HEAD },
    teams: {},
    permissions: {},
    headAfter: HEAD,
    raw: {},
    ...overrides,
    pull: {
      head: HEAD,
      base: 'main',
      user: DEV,
      additions: 7,
      deletions: 5,
      files: files.length,
      commits: commits.length,
      state: 'open',
      draft: false,
      ...overrides.pull,
    },
  }
}

const lines = (values: unknown[]) => values.map((value) => `${JSON.stringify(value)}\n`).join('')

function reply(endpoint: string, jq: string, gh: GhFixture): string {
  if (endpoint.startsWith('orgs/')) {
    const [, org, , slug] = endpoint.split('/')
    return lines(gh.teams[`${org}/${slug}`]!)
  }
  if (endpoint.includes('/collaborators/')) {
    return JSON.stringify(gh.permissions[endpoint.split('/')[4]!])
  }
  if (endpoint.includes('/files?')) return lines(gh.files)
  if (endpoint.includes('/commits?')) return lines(gh.commits)
  if (endpoint.includes('/reviews?')) return lines(gh.reviews)
  if (endpoint.includes('/issues/7/timeline?')) return lines(gh.forcePushes)
  if (endpoint.toLowerCase() !== `repos/${REPO}/pulls/7`) {
    throw new Error(`unexpected endpoint: ${endpoint}`)
  }
  return lines([
    // The full read names the base branch; the closing read only the head and archived state.
    !jq.includes('base: ') ? { head: gh.headAfter, archived: gh.archivedAfter ?? false } : gh.pull,
  ])
}

/** A fake `gh api` that answers from a fixture and records each call's arguments. */
export function fakeGh(gh: GhFixture): { run: RunProcess; calls: string[][] } {
  const calls: string[][] = []
  const run: RunProcess = async (command, args) => {
    const diff = diffReply(command, args, {
      head: HEAD,
      diff: gh.diff,
      ...(gh.diffCode ? { diffCode: gh.diffCode } : {}),
    })
    if (diff) return diff
    if (command !== 'gh' || args[0] !== 'api') throw new Error(`unexpected process: ${command}`)
    calls.push(args)
    const endpoint = args.find((arg) => arg.startsWith('repos/') || arg.startsWith('orgs/'))!
    const raw = Object.entries(gh.raw).find(([part]) => endpoint.includes(part))?.[1]
    if (typeof raw === 'number') return done('', raw, 'gh: Not Found (HTTP 404)')
    return done(raw ?? reply(endpoint, args.at(-1)!, gh))
  }
  return { run, calls }
}

/** Run `supervisor policy check example-org/example-repo 7 ...` against a fixture. */
export async function check(
  gh: GhFixture,
  options: string[] = ['--dir', policyDir('pull-facts'), '--json'],
  env: Record<string, string | undefined> = {},
): Promise<CliResult & { calls: string[][]; shepherdCalls: string[][] }> {
  const { run, calls } = fakeGh(gh)
  const shepherdCalls: string[][] = []
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(['policy', 'check', REPO, '7', ...options], {
    env,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    startMcp: async () => undefined,
    runProcess: run,
    shepherdStatus: async (pull, cwd) => {
      shepherdCalls.push([pull, cwd])
      if (gh.shepherd instanceof Error) throw gh.shepherd
      return gh.shepherd
    },
    now: () => new Date(0),
  })
  return { code, stdout: out.join(''), stderr: err.join(''), calls, shepherdCalls }
}
