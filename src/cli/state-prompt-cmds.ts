import { parseArgs } from 'node:util'
import { need, TEXT, TEXTS, UsageError } from '../state/context.js'
import { planPromptRuns, recordPromptRun, setNextPrompt } from '../state/prompts.js'
import type { StateContext } from './state-context.js'

function parseLap(raw: string, flag: string): number {
  const lap = /^[1-9]\d*$/.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isSafeInteger(lap)) {
    throw new UsageError(`--${flag} must be a positive integer, got '${raw}'`)
  }
  return lap
}

function optionalLap(raw: string | undefined, flag: string): number | undefined {
  return raw === undefined ? undefined : parseLap(raw, flag)
}

function parseCount(raw: string, flag: string): number {
  const count = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isSafeInteger(count)) {
    throw new UsageError(`--${flag} must be a non-negative integer, got '${raw}'`)
  }
  return count
}

export async function runPromptRecord(args: string[], ctx: StateContext): Promise<void> {
  const options = {
    prompt: TEXT,
    'run-id': TEXT,
    outcome: TEXT,
    lap: TEXT,
    'next-lap': TEXT,
    next: TEXT,
    pr: TEXT,
  }
  const { values } = parseArgs({ args, options })
  const run = {
    prompt: need(values.prompt, 'prompt'),
    runId: need(values['run-id'], 'run-id'),
    outcome: need(values.outcome, 'outcome'),
    lap: parseLap(need(values.lap, 'lap'), 'lap'),
    pr: values.pr,
  }
  const next = {
    next: need(values.next, 'next'),
    lap: optionalLap(values['next-lap'], 'next-lap'),
  }
  ctx.print(await recordPromptRun(ctx.dir, run, next, ctx.history, ctx.now))
}

export async function runPromptPlan(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { entry: TEXTS, budget: TEXT } })
  const budget = values.budget === undefined ? undefined : parseCount(values.budget, 'budget')
  const input = { entries: values.entry ?? [], quota: ctx.quota, budget }
  ctx.print(await planPromptRuns(ctx.dir, input))
}

export async function runPromptNext(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { next: TEXT, lap: TEXT } })
  const next = { next: need(values.next, 'next'), lap: optionalLap(values.lap, 'lap') }
  ctx.print(await setNextPrompt(ctx.dir, next))
}
