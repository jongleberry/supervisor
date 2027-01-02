import type { LoadedConfig } from '../config/load.js'
import { listSelected } from '../config/repo-list.js'
import type { Scope } from '../config/types.js'
import { isObject } from '../lib/json.js'
import type { RunProcess } from '../lib/process.js'
import { firstLine } from '../lib/text.js'
import type { Check } from './preflight-checks.js'
import { holdsPrompts, promptProbe, type PromptProbe } from './preflight-prompt-probe.js'

const DEFAULT_FOLLOW_UP = 'follow-up'
const DEFAULT_SCHEDULED_PROMPT = 'scheduled prompt'
const TIMEOUT_MS = 120_000
const LABEL_BATCH_SIZE = 25

interface RepoRef {
  owner: string
  name: string
}

function countRepos(count: number): string {
  return `${count} ${count === 1 ? 'repo' : 'repos'}`
}

async function runGh(run: RunProcess, args: string[]): Promise<string> {
  const result = await run('gh', args, { timeoutMs: TIMEOUT_MS })
  if (result.code !== 0) {
    const output = (result.stderr || result.stdout).trim()
    throw new Error(`gh exited ${result.code}: ${firstLine(output)}`)
  }
  return result.stdout
}

async function listEnforcedRepos(run: RunProcess, scopes: readonly Scope[]): Promise<RepoRef[]> {
  const owners = await listSelected((args) => runGh(run, args), scopes)
  return owners.flatMap(({ owner, names }) => names.map((name) => ({ owner, name })))
}

function graphqlErrorMessage(errors: unknown): string | undefined {
  if (!Array.isArray(errors) || errors.length === 0) {
    return undefined
  }
  const first = errors[0]
  if (isObject(first) && typeof first.message === 'string' && first.message.trim() !== '') {
    return first.message
  }
  return 'GraphQL request returned errors'
}

/** The scheduled-prompt label, checked only in repositories whose probe finds a prompt. */
interface PromptLabel {
  name: string
  probe: PromptProbe
}

interface BatchResult {
  missing: string[]
  withPrompts: number
}

async function checkBatch(
  run: RunProcess,
  batch: readonly RepoRef[],
  baseLabels: readonly string[],
  prompt: PromptLabel | undefined,
): Promise<BatchResult> {
  const labelNames = prompt === undefined ? baseLabels : [...baseLabels, prompt.name]
  const vars = labelNames.map((_, j) => `$l${j}:String!`)
  const fields: string[] = []
  const args = ['api', 'graphql']
  labelNames.forEach((labelName, j) => args.push('-f', `l${j}=${labelName}`))
  let labelFields = labelNames.map((_, j) => `l${j}:label(name:$l${j}){name}`).join(' ')
  if (prompt !== undefined) {
    vars.push('$p:String!')
    args.push('-f', `p=${prompt.probe.expression}`)
    labelFields += ' p:object(expression:$p){... on Tree{entries{name type}}}'
  }
  for (let i = 0; i < batch.length; i += 1) {
    const repo = batch[i]!
    vars.push(`$o${i}:String!`, `$n${i}:String!`)
    fields.push(`r${i}:repository(owner:$o${i},name:$n${i}){${labelFields}}`)
    args.push('-f', `o${i}=${repo.owner}`, '-f', `n${i}=${repo.name}`)
  }
  args.splice(2, 0, '-f', `query=query(${vars.join(',')}){${fields.join(' ')}}`)

  const stdout = await runGh(run, args)
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch (error) {
    throw new Error('gh api graphql printed invalid JSON', { cause: error })
  }
  if (!isObject(parsed)) {
    throw new Error('gh api graphql returned an unexpected response')
  }
  const gqlError = graphqlErrorMessage(parsed.errors)
  if (gqlError !== undefined) {
    throw new Error(gqlError)
  }
  if (!isObject(parsed.data)) {
    throw new Error('gh api graphql returned no data')
  }

  const missing: string[] = []
  let withPrompts = 0
  for (let i = 0; i < batch.length; i += 1) {
    const repo = batch[i]!
    const entry = parsed.data[`r${i}`]
    if (!isObject(entry)) {
      throw new Error(`repository ${repo.owner}/${repo.name} not found in GraphQL response`)
    }
    const prompts = prompt !== undefined && holdsPrompts(prompt.probe, entry.p)
    if (prompts) {
      withPrompts += 1
    }
    labelNames.forEach((labelName, j) => {
      const skipped = j === baseLabels.length && !prompts
      if (!skipped && !isObject(entry[`l${j}`])) {
        missing.push(`${repo.owner}/${repo.name} (${labelName})`)
      }
    })
  }
  return { missing, withPrompts }
}

/**
 * Verify that `labels.followUp` (default `follow-up`) and the configured `labels.needsHuman` exist in every repository selected by scopes in
 * `enforce` mode (plus any owner named with `--enforce-scope` for pre-switch rollout checks).
 * Only `labels.needsHuman` is skipped when not configured. `labels.scheduledPrompt` (default
 * `scheduled prompt`) is also checked, when `scheduledPrompts.glob` is configured, in the repositories
 * where that glob matches a file on the default branch (see `promptProbe`). The labels and the probe
 * are read in one GraphQL query per batch. Missing labels are
 * reported in the detail with `ok: true` so preflight does not exit 1; creating labels is left to
 * a person.
 */
export async function checkLabels(
  run: RunProcess,
  loaded: LoadedConfig | undefined,
  ghOk: boolean,
  enforceScopes: readonly string[],
): Promise<Check> {
  const name = 'labels'
  if (loaded === undefined) {
    return { name, ok: false, detail: 'skipped: the config did not load' }
  }
  const knownOwners = new Set(loaded.config.scopes.map((scope) => scope.owner.toLowerCase()))
  const unknown = [
    ...new Set(enforceScopes.filter((owner) => !knownOwners.has(owner.toLowerCase()))),
  ]
  if (unknown.length > 0) {
    return { name, ok: false, detail: `unknown --enforce-scope: ${unknown.join(', ')}` }
  }
  const forced = new Set(enforceScopes.map((owner) => owner.toLowerCase()))
  const enforced = loaded.config.scopes.filter(
    (scope) => scope.mode !== 'report' || forced.has(scope.owner.toLowerCase()),
  )
  if (enforced.length === 0) {
    return { name, ok: true, detail: 'skipped: no scopes in enforce mode' }
  }
  const needsHuman = loaded.config.labels?.needsHuman
  const followUp = loaded.config.labels?.followUp ?? DEFAULT_FOLLOW_UP
  const labelNames = needsHuman === undefined ? [followUp] : [needsHuman, followUp]
  const glob = loaded.config.scheduledPrompts?.glob
  const prompt =
    glob === undefined
      ? undefined
      : {
          name: loaded.config.labels?.scheduledPrompt ?? DEFAULT_SCHEDULED_PROMPT,
          probe: promptProbe(glob),
        }
  if (!ghOk) {
    return { name, ok: false, detail: 'skipped: gh check failed' }
  }
  try {
    const repos = await listEnforcedRepos(run, enforced)
    if (repos.length === 0) {
      return { name, ok: true, detail: 'no repositories matched' }
    }
    const missing: string[] = []
    let withPrompts = 0
    for (let i = 0; i < repos.length; i += LABEL_BATCH_SIZE) {
      const batch = repos.slice(i, i + LABEL_BATCH_SIZE)
      const result = await checkBatch(run, batch, labelNames, prompt)
      missing.push(...result.missing)
      withPrompts += result.withPrompts
    }
    if (missing.length > 0) {
      return { name, ok: true, detail: `missing: ${missing.join('; ')}` }
    }
    const checked = [
      ...labelNames,
      ...(prompt === undefined ? [] : [`${prompt.name} in ${countRepos(withPrompts)}`]),
    ]
    return { name, ok: true, detail: `${countRepos(repos.length)} checked (${checked.join(', ')})` }
  } catch (error) {
    return { name, ok: false, detail: firstLine((error as Error).message) }
  }
}
