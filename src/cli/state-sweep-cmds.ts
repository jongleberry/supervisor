import { parseArgs } from 'node:util'
import type { SweepPhase } from '../config/phases.js'
import { FLAG, need, TEXT, UsageError } from '../state/context.js'
import { recordPromotion } from '../state/promotions.js'
import { finishSweep, releaseSweep, startSweep } from '../state/sweeps.js'
import type { StateContext } from './state-context.js'

/** Split `--phases A,G2`; the state functions refuse a name that is not a phase. */
function phaseNames(text: string | undefined): SweepPhase[] | undefined {
  return text?.split(',').map((name) => name.trim()) as SweepPhase[] | undefined
}

export async function runSweepStart(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { id: TEXT, 'ttl-minutes': TEXT, phases: TEXT } })
  const ttl = values['ttl-minutes']
  const start = {
    id: need(values.id, 'id'),
    ttlMinutes: ttl === undefined ? undefined : Number(ttl),
    phases: phaseNames(values.phases),
  }
  ctx.print({ sweep: await startSweep(ctx.dir, start, ctx.now) })
}

export async function runSweepDone(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { id: TEXT, phases: TEXT } })
  const finish = { id: values.id, phases: phaseNames(values.phases) }
  ctx.print(await finishSweep(ctx.dir, finish, ctx.now))
}

export async function runSweepRelease(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { id: TEXT } })
  ctx.print(await releaseSweep(ctx.dir, need(values.id, 'id')))
}

function pullNumber(text: string, message: string): number {
  if (!/^[1-9]\d*$/.test(text)) {
    throw new UsageError(message)
  }
  return Number(text)
}

export async function runPromoteRecord(args: string[], ctx: StateContext): Promise<void> {
  const options = {
    pr: TEXT,
    'closed-at': TEXT,
    'window-end': TEXT,
    forget: TEXT,
    'keep-cursor': FLAG,
  }
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true })
  const { pr, forget, 'closed-at': closedAt, 'window-end': windowEnd } = values
  if (positionals.length !== 1) {
    throw new UsageError('one <owner>/<repo> is required')
  }
  const repository = positionals[0]!
  const keepCursor = values['keep-cursor']
  if (windowEnd !== undefined && pr === undefined && closedAt === undefined) {
    if (forget !== undefined) {
      throw new UsageError('--forget takes a pull request number, with --pr and --closed-at')
    }
    if (keepCursor) {
      throw new UsageError('--keep-cursor takes --pr and --closed-at')
    }
    ctx.print(await recordPromotion(ctx.dir, { repository, windowEnd }))
    return
  }
  if (windowEnd !== undefined || pr === undefined || closedAt === undefined) {
    throw new UsageError('pass either --pr with --closed-at, or --window-end')
  }
  const promoted = {
    repository,
    pr: pullNumber(pr, `--pr must be a pull request number, not "${pr}"`),
    closedAt,
    forget:
      forget === undefined
        ? undefined
        : pullNumber(forget, '--forget takes a pull request number, with --pr and --closed-at'),
    keepCursor,
  }
  ctx.print(await recordPromotion(ctx.dir, promoted))
}
