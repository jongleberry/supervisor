import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { REPOSITORY } from '../policy/facts-gh.js'
import { listOpenPulls } from '../pr/ownership.js'
import { pullDrift, type Drift } from '../pr/taxonomy-drift.js'
import { FLAG, TEXT, TEXTS, UsageError } from '../state/context.js'
import { isObject } from '../state/json.js'
import type { CliIo } from './run.js'

export const OWNERSHIP_HELP = `Usage: supervisor pr ownership <owner>/<repo> --sessions <file> [--apply-taxonomy --pr <N>...] [--json]

Reads every open pull request in <owner>/<repo> live and reports, without storing anything:
  stale     its provenance comment names a session that is not in the live session list
  unowned   it has no usable provenance comment from its author, so nobody is known to own it
            (no owner is guessed)
  drift     its milestone or open projects differ from those of the issues it closes
Pull requests whose owner is live and that do not drift are not listed. Exits 0 with its
findings, 1 when GitHub cannot be read, and 2 on a bad command line or session file.

--sessions <file> is the live session list, written by the agent from herdr (agent list, with
--machine <label> for each other configured machine) and its own session list (ListAgents):
  a JSON array of session ids, or of objects with an "id", or {"sessions": [...]}.
An empty list is refused: it would report every claim stale.

--apply-taxonomy --pr <N> writes to GitHub, only to the named pull requests: it adds the missing
milestone (only when the pull request has none) and the missing open projects of its closing
issues. The two flags go together. Without them nothing is written.

Options:
  --sessions <file>   Live session ids (required)
  --apply-taxonomy    Add the missing milestone and projects to the --pr pull requests
  --pr <N>            A pull request --apply-taxonomy may write to (repeatable)
  --json              Print one {pulls, warnings} object
  -h, --help          Show help
`

export interface OwnershipFinding {
  number: number
  title: string
  url: string
  ownership: 'stale' | 'unowned' | 'live'
  owner: { session: string; role: string } | null
  drift: Drift[]
  applied: { milestone: string | null; projects: string[] } | null
}

/** The session ids in a live session list file; throws a UsageError for any other shape. */
export function parseSessions(text: string): Set<string> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new UsageError('--sessions file is not valid JSON')
  }
  const list = isObject(raw) ? raw.sessions : raw
  if (!Array.isArray(list)) throw new UsageError('--sessions file must hold a list of sessions')
  const ids = new Set<string>()
  for (const entry of list) {
    const id = isObject(entry) ? entry.id : entry
    if (typeof id !== 'string' || id.trim() === '') {
      throw new UsageError('every session must be a non-empty id or an object with an "id"')
    }
    ids.add(id.trim())
  }
  if (ids.size === 0)
    throw new UsageError('--sessions lists no sessions; every claim would be stale')
  return ids
}

export function formatOwnership(findings: OwnershipFinding[], warnings: string[]): string {
  const lines = findings.flatMap((f) => {
    const head = `#${f.number}  ${f.title.replace(/[\r\n]+/g, ' ')}`
    const claim =
      f.ownership === 'unowned'
        ? 'unowned: no provenance comment'
        : `stale: ${f.owner!.role} session ${f.owner!.session} is not live`
    return [
      head,
      ...(f.ownership === 'live' ? [] : [`  ${claim}`]),
      ...f.drift.map(
        (d) =>
          `  drift: ${d.kind} of ${d.issue} is "${d.expected}"; the PR has ${d.actual ?? 'none'}`,
      ),
      ...(f.applied
        ? [
            `  applied: milestone ${f.applied.milestone ?? 'none'}, projects ${f.applied.projects.join(', ') || 'none'}`,
          ]
        : []),
    ]
  })
  const notes = warnings.map((w) => `warning: ${w}`)
  const out = [...lines, ...notes]
  return out.length > 0 ? `${out.join('\n')}\n` : 'No findings.\n'
}

export async function runOwnership(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(OWNERSHIP_HELP)
    return 0
  }
  let repository: string
  let live: Set<string>
  let json: boolean
  let applyTo: Set<number>
  try {
    const { values, positionals } = parseArgs({
      args,
      options: { json: FLAG, sessions: TEXT, 'apply-taxonomy': FLAG, pr: TEXTS },
      allowPositionals: true,
    })
    if (positionals.length !== 1 || !REPOSITORY.test(positionals[0]!)) {
      throw new UsageError('expected exactly one <owner>/<repo> argument')
    }
    repository = positionals[0]!
    if (values.sessions === undefined) throw new UsageError('--sessions <file> is required')
    json = values.json === true
    const numbers = (values.pr ?? []).map((text) => {
      if (!/^[1-9]\d{0,9}$/.test(text)) throw new UsageError(`--pr '${text}' must be a PR number`)
      return Number(text)
    })
    if ((values['apply-taxonomy'] === true) !== numbers.length > 0) {
      throw new UsageError('--apply-taxonomy and --pr <N> go together: it writes only to those PRs')
    }
    applyTo = new Set(numbers)
    live = parseSessions(await readFile(values.sessions, 'utf8'))
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    io.stderr(
      `supervisor pr ownership: ${missing ? '--sessions file was not found' : (error as Error).message}\n${OWNERSHIP_HELP}`,
    )
    return 2
  }
  try {
    const findings: OwnershipFinding[] = []
    const warnings: string[] = []
    const { pulls, projectsError } = await listOpenPulls(io.runProcess, repository)
    if (projectsError !== null) {
      warnings.push(`project drift is unknown, the projects could not be read: ${projectsError}`)
    }
    for (const pull of pulls) {
      if (projectsError === null && pull.projects === null) {
        warnings.push(
          `project drift is unknown for #${pull.number}, it was not on the projects page`,
        )
      }
      const report = await pullDrift(io.runProcess, pull, applyTo.has(pull.number))
      const ownership =
        pull.owner === null ? 'unowned' : live.has(pull.owner.session) ? 'live' : 'stale'
      warnings.push(...report.warnings)
      if (ownership === 'live' && report.drift.length === 0) continue
      const { number, title, url, owner } = pull
      findings.push({
        number,
        title,
        url,
        ownership,
        owner,
        drift: report.drift,
        applied: report.applied,
      })
    }
    io.stdout(
      json
        ? `${JSON.stringify({ pulls: findings, warnings })}\n`
        : formatOwnership(findings, warnings),
    )
    return 0
  } catch (error) {
    io.stderr(`supervisor pr ownership: ${(error as Error).message}\n`)
    return 1
  }
}
