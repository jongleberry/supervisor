import { parseArgs } from 'node:util'
import { loadConfig, requireStateDir } from '../config/load.js'
import type { CliIo } from './run.js'
import { OUTCOMES, type LogEntry, type Outcome } from '../policylog/entry.js'
import { formatEntry } from '../policylog/format.js'
import { readAllEntries } from '../policylog/store.js'

export const LOG_HELP = `Usage:
  supervisor policy log [--since <iso>] [--repo <owner/repo>] [--pr <owner/repo#N>]
                        [--outcome merge|person|blocked|closed|pending|held] [--json]

Prints the merge-policy decision log, <stateDir>/policy-log.jsonl, oldest first: one entry for each
policy check that ran against a real pull request (policy check, state merge-record, state
merge-stack), and the stack layers merge-stack held, which <stateDir>/policy-holds.jsonl keeps apart.
It never reads GitHub. Each file keeps the newest 1000 entries.

  --since <iso>     Only entries at or after this time.
  --repo <o/r>      Only this repository.
  --pr <o/r#N>      Only this pull request.
  --outcome <o>     merge: the next step was merge. blocked: a blocker forced it to a person.
                    closed: the pull request was already merged or closed (not a policy decision).
                    person: the policy needs a person. pending: nobody is needed yet (run
                    pr-shepherd, request a review, collect classifiers, or only a shadow rule).
                    held: merge-stack held a stack layer on a stack readiness check (not a policy
                    decision).
  --json            Print a JSON array of the entries.

Exit codes: 0 printed (possibly nothing), 2 bad arguments or no stateDir in the config.
`

const PR = /^[\w.-]+\/[\w.-]+#\d+$/
const REPO = /^[\w.-]+\/[\w.-]+$/

interface Filter {
  since?: number
  repo?: string
  pr?: string
  outcome?: Outcome
}

/** The filter the arguments name, or the usage error. */
function parseFilter(values: Record<string, string | undefined>): Filter | string {
  const { since, repo, pr, outcome } = values
  const filter: Filter = {}
  if (since !== undefined) {
    filter.since = Date.parse(since)
    if (Number.isNaN(filter.since)) return `--since '${since}' must be an ISO time`
  }
  if (repo !== undefined) {
    if (!REPO.test(repo)) return `--repo '${repo}' must look like <owner>/<repo>`
    filter.repo = repo.toLowerCase()
  }
  if (pr !== undefined) {
    if (!PR.test(pr)) return `--pr '${pr}' must look like <owner>/<repo>#<N>`
    filter.pr = pr.toLowerCase()
  }
  if (outcome !== undefined) {
    if (!OUTCOMES.includes(outcome as Outcome)) {
      return `--outcome '${outcome}' must be one of ${OUTCOMES.join(', ')}`
    }
    filter.outcome = outcome as Outcome
  }
  return filter
}

function matches(entry: LogEntry, filter: Filter): boolean {
  const pr = entry.pr.toLowerCase()
  return (
    (filter.since === undefined || Date.parse(entry.at) >= filter.since) &&
    (filter.repo === undefined || pr.startsWith(`${filter.repo}#`)) &&
    (filter.pr === undefined || pr === filter.pr) &&
    (filter.outcome === undefined || entry.outcome === filter.outcome)
  )
}

export async function runPolicyLog(args: string[], io: CliIo): Promise<number> {
  const text = { type: 'string' } as const
  let parsed
  try {
    parsed = parseArgs({
      args,
      options: { since: text, repo: text, pr: text, outcome: text, json: { type: 'boolean' } },
    })
  } catch (error) {
    io.stderr(`${(error as Error).message}\n${LOG_HELP}`)
    return 2
  }
  const filter = parseFilter(parsed.values as Record<string, string | undefined>)
  if (typeof filter === 'string') {
    io.stderr(`${filter}\n${LOG_HELP}`)
    return 2
  }
  let entries: LogEntry[]
  try {
    entries = await readAllEntries(requireStateDir(await loadConfig(io.env, process.cwd())))
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`)
    return 2
  }
  const shown = entries.filter((entry) => matches(entry, filter))
  io.stdout(
    parsed.values.json ? `${JSON.stringify(shown, null, 2)}\n` : shown.map(formatEntry).join(''),
  )
  return 0
}
