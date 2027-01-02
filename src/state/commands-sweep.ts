import { parseArgs } from 'node:util'
import { LAST_PHASE_RUN_AT_KEYS } from '../config/phases.js'
import { need, TEXT, UsageError, type StateContext } from './context.js'
import { isObject, type JsonObject } from '../lib/json.js'
import { parsePhases } from './phase-list.js'
import { loadState, objectField, saveState, StateError } from './store.js'

/** A sweep that has not finished after this long is taken to have crashed. */
export const DEFAULT_TTL_MINUTES = 120

/**
 * Claim the one sweep that may run at a time. `supervisor state` holds the state lock for one
 * update only, so a sweep records itself in `sweep` and every other sweep refuses to start until
 * `sweep-done` clears it or the claim is older than the limit. The same id may claim again. A job that
 * runs only some phases names them with `--phases`; the claim is still one, so a job that comes due
 * while another runs skips and reruns after the first finishes.
 */
export async function sweepStart(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { id: TEXT, 'ttl-minutes': TEXT, phases: TEXT } })
  const id = need(values.id, 'id')
  const ttl = Number(values['ttl-minutes'] ?? DEFAULT_TTL_MINUTES)
  if (!Number.isFinite(ttl) || ttl <= 0) {
    throw new UsageError('--ttl-minutes must be a positive number')
  }
  const phases = parsePhases(values.phases)
  const state = await loadState(ctx.dir)
  const startedAt = ctx.now()
  const held = state.sweep
  if (isObject(held) && held.id !== id && typeof held.startedAt === 'string') {
    const ageMinutes = (Date.parse(startedAt) - Date.parse(held.startedAt)) / 60_000
    if (ageMinutes < ttl) {
      throw new StateError(
        `sweep ${JSON.stringify(held.id)} started at ${held.startedAt} is still running; skip this sweep`,
      )
    }
  }
  const sweep = { id, startedAt, ...(phases === undefined ? {} : { phases }) }
  state.sweep = sweep
  await saveState(ctx.dir, state)
  ctx.print({ sweep })
}

const NO_ID_WARNING =
  'no --id: released the claim without checking its owner; pass the --id given to sweep-start'

/**
 * Drop the claim only while `id` still holds it. A sweep that outlived the limit may have lost its
 * claim to a newer one, and clearing that would let a third sweep start under the successor.
 * Without an id the claim is cleared as before, so skill text that predates `--id` keeps working.
 */
function release(state: JsonObject, id: string | undefined): JsonObject {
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
 * or, with `--phases`, only those phases' `lastPhaseRunAt` (`addedPhaseRunAt` for a phase newer than
 * CLI 0.5.26). A taken-over claim stays with its new owner but the finished run still advances the
 * times.
 */
export async function sweepDone(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { id: TEXT, phases: TEXT } })
  const phases = parsePhases(values.phases)
  const state = await loadState(ctx.dir)
  const now = ctx.now()
  const claim = release(state, values.id)
  if (phases === undefined) {
    state.lastSweepAt = now
    await saveState(ctx.dir, state)
    ctx.print({ lastSweepAt: now, ...claim })
    return
  }
  // A phase-scoped run advances only its own phases' last-run time, never `lastSweepAt`. A phase
  // CLI 0.5.26 does not know goes in `addedPhaseRunAt`, so that CLI can still write `lastPhaseRunAt`.
  const written: Record<string, Record<string, string>> = {}
  for (const phase of phases) {
    const field = LAST_PHASE_RUN_AT_KEYS.includes(phase) ? 'lastPhaseRunAt' : 'addedPhaseRunAt'
    objectField(state, field)[phase] = now
    written[field] = { ...written[field], [phase]: now }
  }
  await saveState(ctx.dir, state)
  ctx.print({ ...written, ...claim })
}

/** Release the claim of an interrupted sweep, if `--id` still holds it; no last-run time moves. */
export async function sweepRelease(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { id: TEXT } })
  const state = await loadState(ctx.dir)
  const claim = release(state, need(values.id, 'id'))
  await saveState(ctx.dir, state)
  ctx.print({ sweep: state.sweep ?? null, ...claim })
}
