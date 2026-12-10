/**
 * The ids one agent session can be known by. A provenance section records every one it has, so
 * the sweep can match a live session whichever form it lists (see `supervisor pr ownership`).
 */
export const ID_ENV: Readonly<Record<string, string>> = {
  CLAUDE_CODE_SESSION_ID: 'claude-local',
  CLAUDE_CODE_BRIDGE_SESSION_ID: 'claude-cloud',
  CODEX_THREAD_ID: 'codex-thread',
  ANTIGRAVITY_CONVERSATION_ID: 'agy-conversation',
  GROK_SESSION_ID: 'grok-session',
  HERDR_PANE_ID: 'herdr-pane',
  HERDR_WORKSPACE_ID: 'herdr-workspace',
}

/** The kind of session id each harness (a `herdr agent list` `agent` name) lists for a live session. */
export const HARNESS_KIND: Readonly<Record<string, string>> = {
  claude: 'claude-local',
  codex: 'codex-thread',
  agy: 'agy-conversation',
  grok: 'grok-session',
  devin: 'devin-session',
}

export const PANE = 'herdr-pane'
export const WORKSPACE = 'herdr-workspace'
export const MACHINE = 'machine'
export const CLOUD = 'claude-cloud'

/** A pane, workspace or machine is not a harness session id: it names where the session runs. */
export const isPlace = (kind: string): boolean =>
  kind === PANE || kind === WORKSPACE || kind === MACHINE

export type SessionIds = Record<string, string>

const KIND_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const VALUE_RE = /^[A-Za-z0-9._:-]+$/

/** Why `kind` and `value` cannot be written as one `kind=value` token of an `ids` line, if so. */
export function idProblem(kind: string, value: string): string | undefined {
  if (!KIND_RE.test(kind)) return `id kind '${kind}' must be lowercase words joined by hyphens`
  if (!VALUE_RE.test(value)) return `id '${kind}' must be letters, digits and . _ : - only`
  return undefined
}

/** `kind=value, kind=value`, the value of a provenance `ids` line, in a stable order. */
export function formatIds(ids: SessionIds): string {
  return Object.entries(ids)
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([kind, value]) => `${kind}=${value}`)
    .join(', ')
}

/** Parses the value of an `ids` line; `error` names the first token that is not `kind=value`. */
export function parseIds(text: string): { ids: SessionIds; error?: string } {
  const ids: SessionIds = {}
  for (const token of text.split(',')) {
    const trimmed = token.trim()
    const at = trimmed.indexOf('=')
    const kind = at === -1 ? trimmed : trimmed.slice(0, at)
    const value = at === -1 ? '' : trimmed.slice(at + 1)
    const problem = idProblem(kind, value)
    if (problem !== undefined) return { ids, error: `'${trimmed}': ${problem}` }
    if (Object.hasOwn(ids, kind)) return { ids, error: `id kind '${kind}' appears twice` }
    ids[kind] = value
  }
  return { ids }
}

/** The kind of a bare session id that names no kind: a Claude cloud id, else a harness local id. */
export const bareKind = (value: string): string =>
  value.startsWith('session_') ? CLOUD : 'session'

/** The machine label herdr panes of this process are qualified by: `SUPERVISOR_MACHINE`, else the short hostname. */
export function machineLabel(env: Record<string, string | undefined>, hostname: string): string {
  return (env.SUPERVISOR_MACHINE?.trim() || hostname.split('.')[0]!).toLowerCase()
}

/**
 * The ids in `env`, plus the machine label when a herdr pane is present, because pane ids repeat
 * across machines. Values that cannot be recorded are left out.
 */
export function collectSessionIds(
  env: Record<string, string | undefined>,
  hostname: string,
): SessionIds {
  const ids: SessionIds = {}
  for (const [name, kind] of Object.entries(ID_ENV)) {
    const value = env[name]?.trim()
    if (value !== undefined && idProblem(kind, value) === undefined) ids[kind] = value
  }
  const machine = machineLabel(env, hostname)
  if (ids[PANE] !== undefined && idProblem(MACHINE, machine) === undefined) ids[MACHINE] = machine
  return ids
}

/** The id a provenance `session` field should hold: the harness's own id, else the cloud id, else the pane. */
export function primarySession(ids: SessionIds): string | null {
  const own = Object.keys(ids).find((kind) => !isPlace(kind) && kind !== CLOUD)
  return ids[own ?? CLOUD] ?? ids[PANE] ?? null
}
