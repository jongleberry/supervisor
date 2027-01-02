import { isSweepPhase, LAST_PHASE_RUN_AT_KEYS, type SweepPhase } from '../config/phases.js'
import { UsageError } from './context.js'
import { isObject, type Json, type JsonObject } from '../lib/json.js'
import { refuseWhenStopped } from './stop.js'
import {
  loadState,
  objectField,
  saveState,
  StateError,
  updateState,
  withStateLock,
} from './store.js'

/** A sweep that has not finished after this long is taken to have crashed. */
export const DEFAULT_TTL_MINUTES = 120

/** Who claims the one running sweep. */
export interface SweepStart {
  id: string
  /** How old another id's claim must be before this one replaces it; 120 when left out. */
  ttlMinutes?: number | undefined
  /** The phases this sweep runs, recorded in the claim. */
  phases?: readonly SweepPhase[] | undefined
}

/** The claim as it is stored. */
export type SweepClaim = { id: string; startedAt: string; phases?: SweepPhase[] }

/** What became of a claim: nothing to say when it was released. */
export type SweepRelease = {
  /** Another sweep holds the claim now, so it was left alone. */
  sweepClaim?: 'taken-over'
  heldBy?: Json
  warning?: string
}

/** The times a finished sweep set, and what became of its claim. */
export type SweepFinish = SweepRelease & {
  lastSweepAt?: string
  lastPhaseRunAt?: Record<string, string>
  addedPhaseRunAt?: Record<string, string>
}

/** The distinct phases; refuses a name that is not one. */
function checkPhases(names: readonly string[]): SweepPhase[] {
  const bad = names.find((name) => !isSweepPhase(name))
  if (bad !== undefined) {
    throw new UsageError(
      `--phases: ${JSON.stringify(bad)} is not a sweep phase (A-G, G2, G3, G4, J, P)`,
    )
  }
  return [...new Set(names as readonly SweepPhase[])]
}

/**
 * Claim the one sweep that may run at a time. The state lock is held for one update only, so a
 * sweep records itself in `sweep` and every other sweep refuses to start until `finishSweep` clears
 * it or the claim is older than the limit. The same id may claim again. A job that runs only some
 * phases names them; the claim is still one, so a job that comes due while another runs skips and
 * reruns after the first finishes. Throws `StoppedError` while a stop switch is set.
 */
export async function startSweep(
  dir: string,
  { id, ttlMinutes = DEFAULT_TTL_MINUTES, phases }: SweepStart,
  now: () => string,
): Promise<SweepClaim> {
  const refuseStopped = () => refuseWhenStopped(dir, 'supervisor state sweep-start', true)
  // Checked before the lock is taken, so a stuck lock never delays the refusal.
  await refuseStopped()
  if (!Number.isFinite(ttlMinutes) || ttlMinutes <= 0) {
    throw new UsageError('--ttl-minutes must be a positive number')
  }
  const named = phases === undefined ? {} : { phases: checkPhases(phases) }
  return await withStateLock(dir, async () => {
    // Checked again under the lock: a stop set while this waited for the lock must still refuse.
    await refuseStopped()
    const state = await loadState(dir)
    const startedAt = now()
    const held = state.sweep
    if (isObject(held) && held.id !== id && typeof held.startedAt === 'string') {
      const ageMinutes = (Date.parse(startedAt) - Date.parse(held.startedAt)) / 60_000
      if (ageMinutes < ttlMinutes) {
        throw new StateError(
          `sweep ${JSON.stringify(held.id)} started at ${held.startedAt} is still running; skip this sweep`,
        )
      }
    }
    const sweep: SweepClaim = { id, startedAt, ...named }
    state.sweep = sweep
    await saveState(dir, state)
    return sweep
  })
}

const NO_ID_WARNING =
  'no --id: released the claim without checking its owner; pass the --id given to sweep-start'

/**
 * Drop the claim only while `id` still holds it. A sweep that outlived the limit may have lost its
 * claim to a newer one, and clearing that would let a third sweep start under the successor.
 * Without an id the claim is cleared as before, so skill text that predates `--id` keeps working.
 */
function release(state: JsonObject, id: string | undefined): SweepRelease {
  const held = state.sweep
  if (id === undefined) {
    delete state.sweep
    return { warning: NO_ID_WARNING }
  }
  if (isObject(held) && held.id !== id) {
    return { sweepClaim: 'taken-over', heldBy: held.id ?? null }
  }
  delete state.sweep
  return {}
}

/**
 * Finish a sweep: release its claim when it still holds it and set the last-run time, `lastSweepAt`
 * or, with `phases`, only those phases' `lastPhaseRunAt` (`addedPhaseRunAt` for a phase newer than
 * CLI 0.5.26). A taken-over claim stays with its new owner but the finished run still advances the
 * times.
 */
export async function finishSweep(
  dir: string,
  { id, phases }: { id?: string | undefined; phases?: readonly SweepPhase[] | undefined },
  now: () => string,
): Promise<SweepFinish> {
  const named = phases === undefined ? undefined : checkPhases(phases)
  return await updateState(dir, (state) => {
    const at = now()
    const claim = release(state, id)
    if (named === undefined) {
      state.lastSweepAt = at
      return { lastSweepAt: at, ...claim }
    }
    // A phase-scoped run advances only its own phases' last-run time, never `lastSweepAt`. A phase
    // CLI 0.5.26 does not know goes in `addedPhaseRunAt`, so that CLI can still write `lastPhaseRunAt`.
    const written: Record<string, Record<string, string>> = {}
    for (const phase of named) {
      const field = LAST_PHASE_RUN_AT_KEYS.includes(phase) ? 'lastPhaseRunAt' : 'addedPhaseRunAt'
      objectField(state, field)[phase] = at
      written[field] = { ...written[field], [phase]: at }
    }
    return { ...written, ...claim }
  })
}

/** Release the claim of an interrupted sweep, if `id` still holds it; no last-run time moves. */
export async function releaseSweep(
  dir: string,
  id: string,
): Promise<SweepRelease & { sweep: Json }> {
  return await updateState(dir, (state) => {
    const claim = release(state, id)
    return { sweep: state.sweep ?? null, ...claim }
  })
}
