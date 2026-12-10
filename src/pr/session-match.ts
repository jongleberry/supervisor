import { UsageError } from '../state/context.js'
import { isObject } from '../state/json.js'
import {
  CLOUD,
  HARNESS_KIND,
  MACHINE,
  PANE,
  bareKind,
  isPlace,
  type SessionIds,
} from './session-ids.js'

/** One live session as the sweep lists it: every id it has, and where it runs. */
export interface LiveSession {
  /** Every id value, typed or bare. */
  values: Set<string>
  /** Harness session ids by kind (`claude-local`, `codex-thread`, ...). */
  typed: Map<string, string>
  /** Kinds of bare ids (`session`, `claude-cloud`). */
  bare: Set<string>
  pane?: string
  machine?: string
}

export type Ownership = 'live' | 'stale' | 'unknown'

/** What a provenance section records about its session. */
export interface Claim {
  session: string
  ids: SessionIds
}

function text(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim() === '') {
    throw new UsageError(`a session's "${name}" must be a non-empty string`)
  }
  return value.trim()
}

function parseEntry(entry: unknown): LiveSession {
  const live: LiveSession = { values: new Set(), typed: new Map(), bare: new Set() }
  const raw: Record<string, unknown> = isObject(entry) ? entry : { id: entry }
  const id = text(raw.id, 'id')
  const harness = text(raw.harness, 'harness')
  const place: { pane?: string; machine?: string } = {}
  const kind = id === undefined || harness === undefined ? undefined : HARNESS_KIND[harness]
  if (id !== undefined) {
    live.values.add(id)
    if (kind === undefined) live.bare.add(bareKind(id))
    else live.typed.set(kind, id)
  }
  if (raw.ids !== undefined) {
    if (!isObject(raw.ids)) throw new UsageError('a session\'s "ids" must be an object of id kinds')
    for (const [name, value] of Object.entries(raw.ids)) {
      const clean = text(value, `ids.${name}`)!
      // A pane or machine named in `ids` is a place, matched through the guarded pane path.
      if (name === PANE) place.pane = clean
      else if (name === MACHINE) place.machine = clean
      else if (!isPlace(name)) {
        live.values.add(clean)
        live.typed.set(name, clean)
      }
    }
  }
  const pane = text(raw.pane, 'pane') ?? place.pane
  const machine = text(raw.machine, 'machine') ?? place.machine
  text(raw.workspace, 'workspace')
  if (pane !== undefined) live.pane = pane
  if (machine !== undefined) live.machine = machine.toLowerCase()
  if (live.values.size === 0 && pane === undefined) {
    throw new UsageError(
      'every session must be a non-empty id or an object with an id, ids or pane',
    )
  }
  return live
}

/** The live sessions in a session list file; throws a UsageError for any other shape. */
export function parseSessions(content: string): LiveSession[] {
  let raw: unknown
  try {
    raw = JSON.parse(content)
  } catch {
    throw new UsageError('--sessions file is not valid JSON')
  }
  const list = isObject(raw) ? raw.sessions : raw
  if (!Array.isArray(list)) throw new UsageError('--sessions file must hold a list of sessions')
  if (list.length === 0) {
    throw new UsageError('--sessions lists no sessions; every claim would be stale')
  }
  return list.map(parseEntry)
}

/** The harness session ids a claim records, by kind; a bare `session` has the kind of its shape. */
function recordedKinds(claim: Claim): Map<string, string> {
  const kinds = new Map<string, string>()
  for (const [kind, value] of Object.entries(claim.ids)) if (!isPlace(kind)) kinds.set(kind, value)
  if (!Object.values(claim.ids).includes(claim.session))
    kinds.set(bareKind(claim.session), claim.session)
  return kinds
}

/**
 * Whether a claimed session is live. Any recorded id equal to a live id is a match. A recorded
 * pane (on the same machine, when both name one) is a match too, unless the live session and the
 * claim both carry a harness session id of the same kind and they differ: the pane was reused.
 * A claim whose every id is of a kind the list does not carry at all is `unknown`, not `stale`.
 */
export function matchOwnership(claim: Claim, live: LiveSession[]): Ownership {
  const recorded = recordedKinds(claim)
  const values = new Set([claim.session])
  for (const [kind, value] of Object.entries(claim.ids)) if (!isPlace(kind)) values.add(value)
  // A bare local `session` has no kind: any harness id on the pane that is not it means a new session.
  const bareLocal = recorded.has('session')
  const pane = claim.ids[PANE]
  const machine = claim.ids[MACHINE]
  for (const session of live) {
    if ([...values].some((value) => session.values.has(value))) return 'live'
    const here = pane !== undefined && session.pane === pane
    const sameMachine =
      machine === undefined ||
      session.machine === undefined ||
      machine.toLowerCase() === session.machine
    const reused = [...session.typed].some(([kind, value]) => {
      const mine = claim.ids[kind]
      return mine === undefined ? bareLocal && kind !== CLOUD : mine !== value
    })
    if (here && sameMachine && !reused) return 'live'
  }
  const carried = new Set<string>(
    live.flatMap((session) => [...session.typed.keys(), ...session.bare]),
  )
  if (live.some((session) => session.pane !== undefined)) carried.add(PANE)
  const isCarried = (kind: string): boolean => {
    if (carried.has(kind)) return true
    const local = kind !== CLOUD && kind !== PANE
    const anyLocal = [...carried].some((k) => k !== CLOUD && k !== PANE)
    // A bare local id stands for a harness id of any kind, whichever side is bare.
    return local && (kind === 'session' ? anyLocal : carried.has('session'))
  }
  const kinds = [...recorded.keys(), ...(pane === undefined ? [] : [PANE])]
  return kinds.some(isCarried) ? 'stale' : 'unknown'
}
