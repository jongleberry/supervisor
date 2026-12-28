import { parseArgs } from 'node:util'
import { loadConfig } from '../config/load.js'
import { inactiveReason, listSelected, type GhRead } from '../config/repo-list.js'
import { FLAG, REPOSITORY, TEXT } from '../state/context.js'
import { dumps } from '../state/json.js'
import type { CliIo } from './run.js'

const TIMEOUT_MS = 120_000

const REPOS_HELP = `Usage: supervisor repos [--owner <owner>] [--json]
       supervisor repos --check <owner>/<repo> [--json]

Lists the repositories the config selects, with the same code "supervisor preflight" and
"supervisor wait" use, so a worker gets the list they have. Archived and disabled repositories are
dropped. A scope of kind "user" whose owner is the signed-in user includes that user's private
repositories (read through "user/repos"); another user's scope lists public ones only. The config
is $SUPERVISOR_CONFIG, else .supervisor.json in the current directory, then ~/.supervisor.json if absent. Workers use this command
instead of calling the repository API themselves.

Output is one "<owner>/<repo>" per line. With --json it is one object:
{"repositories": ["<owner>/<repo>", ...], "scopes": [{"owner", "kind", "mode", "repos",
"excludeForks", "excludedRepos", "selected": ["<repo>", ...]}]}. "repos", "excludeForks" and
"excludedRepos" are the scope's configuration; "selected" is what it selects now.

--check reads one repository live and exits 1, naming it, when it is archived or disabled, so a
sweep checks right before it sends a worker or merges ("owner/repo is archived"). It prints
"<owner>/<repo> is active" and exits 0 otherwise. With --json it prints {"repository", "active",
"reason"}.

Options:
  --owner <owner>   List only this configured scope owner
  --check <o>/<r>   Check that one repository is still active, instead of listing
  --json            Print the JSON object
  -h, --help        Show help
`

async function check(repository: string, json: boolean, io: CliIo, read: GhRead): Promise<number> {
  const reason = await inactiveReason(read, repository)
  if (json) {
    io.stdout(`${dumps({ repository, active: reason === undefined, reason: reason ?? null })}\n`)
  } else {
    io.stdout(`${reason ?? `${repository} is active`}\n`)
  }
  return reason === undefined ? 0 : 1
}

async function list(owner: string | undefined, json: boolean, io: CliIo, read: GhRead) {
  const loaded = await loadConfig(io.env, process.cwd())
  const wanted = owner?.toLowerCase()
  const scopes = loaded.config.scopes.filter(
    (scope) => wanted === undefined || scope.owner.toLowerCase() === wanted,
  )
  if (scopes.length === 0) {
    throw new Error(`supervisor config ${loaded.path}: no scope has owner ${owner}`)
  }
  const owners = await listSelected(read, scopes)
  const repositories = owners.flatMap((entry) => entry.names.map((n) => `${entry.owner}/${n}`))
  if (!json) {
    io.stdout(repositories.map((repository) => `${repository}\n`).join(''))
    return
  }
  const described = owners.flatMap((entry) =>
    entry.scopes.map((scope, i) => ({
      owner: scope.owner,
      kind: scope.kind,
      mode: scope.mode ?? 'enforce',
      repos: scope.repos,
      excludeForks: scope.excludeForks ?? false,
      excludedRepos: scope.excludedRepos ?? [],
      selected: entry.byScope[i]!,
    })),
  )
  io.stdout(`${dumps({ repositories, scopes: described })}\n`)
}

/** `supervisor repos`: the configured repository list, and a live archived check for one. */
export async function runReposCommand(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(REPOS_HELP)
    return 0
  }
  let values: { owner?: string; check?: string; json?: boolean }
  try {
    values = parseArgs({ args, options: { owner: TEXT, check: TEXT, json: FLAG } }).values
    if (values.check !== undefined && !REPOSITORY.test(values.check)) {
      throw new Error(`--check '${values.check}' must look like owner/repo`)
    }
    if (values.check !== undefined && values.owner !== undefined) {
      throw new Error('--check takes no --owner')
    }
  } catch (error) {
    io.stderr(`supervisor repos: ${(error as Error).message}\n${REPOS_HELP}`)
    return 2
  }
  const read: GhRead = async (ghArgs) => {
    const result = await io.runProcess('gh', ghArgs, { timeoutMs: TIMEOUT_MS })
    if (result.code !== 0) {
      throw new Error(`gh exited ${result.code}: ${result.stderr.trim().slice(0, 200)}`)
    }
    return result.stdout
  }
  try {
    if (values.check !== undefined) {
      return await check(values.check, values.json === true, io, read)
    }
    await list(values.owner, values.json === true, io, read)
    return 0
  } catch (error) {
    io.stderr(`supervisor repos: ${(error as Error).message}\n`)
    return 1
  }
}
