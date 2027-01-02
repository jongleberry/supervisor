import type { RunProcess } from '../lib/process.js'
import { parseRepoList, REPO_LIST_JQ, repoListEndpoint, selectRepos } from './repos.js'
import type { Scope } from './types.js'

/** Runs one `gh` call and returns its stdout; it throws when `gh` fails. */
export type GhRead = (args: string[]) => Promise<string>

const TIMEOUT_MS = 120_000

/** Reads GitHub with the `gh` command and its login. */
export function ghRead(run: RunProcess): GhRead {
  return async (args) => {
    const result = await run('gh', args, { timeoutMs: TIMEOUT_MS })
    if (result.code !== 0) {
      throw new Error(`gh exited ${result.code}: ${result.stderr.trim().slice(0, 200)}`)
    }
    return result.stdout
  }
}

/** One owner's live repositories, as the GitHub listing gives them, with the scopes that select. */
export interface OwnerRepos {
  owner: string
  scopes: Scope[]
  /** The names that any of the owner's scopes selects, sorted. */
  names: string[]
  /** What each scope selects alone, in the order the scopes list them. */
  byScope: string[][]
}

function groupByOwner(scopes: readonly Scope[]): Map<string, Scope[]> {
  const byOwner = new Map<string, Scope[]>()
  for (const scope of scopes) {
    const key = scope.owner.toLowerCase()
    const existing = byOwner.get(key)
    if (existing) {
      existing.push(scope)
    } else {
      byOwner.set(key, [scope])
    }
  }
  return byOwner
}

/**
 * The repositories the scopes select, owner by owner, with archived and disabled ones dropped by
 * the listing itself. This is the one list every command uses (preflight, wait, `supervisor
 * repos`). A user scope first asks who is signed in: only that user's own listing includes private
 * repositories, so a scope of kind `user` whose owner is not the signed-in user lists public ones.
 */
export async function listSelected(read: GhRead, scopes: readonly Scope[]): Promise<OwnerRepos[]> {
  const owners: OwnerRepos[] = []
  let login: string | undefined
  for (const ownerScopes of groupByOwner(scopes).values()) {
    const first = ownerScopes[0]!
    const owner = first.owner
    if (first.kind === 'user') {
      login ??= (await read(['api', 'user', '--jq', '.login'])).trim()
    }
    const endpoint = repoListEndpoint(first, first.kind === 'user' ? login : undefined)
    const listed = parseRepoList(await read(['api', '--paginate', endpoint, '--jq', REPO_LIST_JQ]))
    owners.push({
      owner,
      scopes: ownerScopes,
      names: selectRepos(ownerScopes, listed),
      byScope: ownerScopes.map((scope) => selectRepos([scope], listed)),
    })
  }
  return owners
}

/** The `--jq` filter that reads whether one repository can still take work. */
const STATE_JQ = '{archived: (.archived // false), disabled: (.disabled // false)}'

/** Why a repository cannot take work, read live, or undefined when it can. */
export async function inactiveReason(
  read: GhRead,
  repository: string,
): Promise<string | undefined> {
  const stdout = await read(['api', `repos/${repository}`, '--jq', STATE_JQ])
  const state = JSON.parse(stdout) as { archived: boolean; disabled: boolean }
  if (state.archived) {
    return `${repository} is archived`
  }
  return state.disabled ? `${repository} is disabled` : undefined
}
