import { parseArgs } from 'node:util'
import { need, TEXT, TEXTS, UsageError, type StateContext } from './context.js'
import { isObject, type Json, type JsonObject } from '../lib/json.js'
import { planPrompts } from './prompt-plan.js'
import { arrayField, loadState, objectField, saveState } from './store.js'

function parseLap(raw: string, flag = 'lap'): number {
  const lap = /^[1-9]\d*$/.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isSafeInteger(lap)) {
    throw new UsageError(`--${flag} must be a positive integer, got '${raw}'`)
  }
  return lap
}

function parseCount(raw: string, flag: string): number {
  const count = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isSafeInteger(count)) {
    throw new UsageError(`--${flag} must be a non-negative integer, got '${raw}'`)
  }
  return count
}

/**
 * Drop pre-lap run objects from earlier state files so the first `sp-record` or `sp-next` write
 * after upgrading fits `schemas/state.json`. Entries that carry `lap` (even an invalid one) or are
 * not objects are left intact so the schema rejects them.
 */
function dropLegacyRuns(runs: Json[]): Json[] {
  return runs.filter((run) => !(isObject(run) && !Object.hasOwn(run, 'lap')))
}

/**
 * Set `next` and the lap it is on, in the same write. Without a lap the stored one is dropped,
 * since it belonged to the old `next`; `sp-plan` then derives the lap from the runs.
 */
function setNext(prompts: JsonObject, next: string, lap: string | undefined, flag: string): void {
  prompts.next = next
  if (lap === undefined) {
    delete prompts.lap
  } else {
    prompts.lap = parseLap(lap, flag)
  }
}

/**
 * Keep the last `history` runs, plus the newest run of every other prompt. The plan reads each
 * prompt's latest lap, so an early finisher's lap must outlive the cap while `next` is stuck behind
 * an unfinished entry; the extra records are bounded by the number of rotation entries.
 */
function pruneRuns(runs: Json[], history: number): Json[] {
  const seen = new Set<unknown>()
  const kept: Json[] = []
  for (let index = runs.length - 1; index >= 0; index--) {
    const run = runs[index]!
    const prompt = Object(run).prompt
    if (index >= runs.length - history || !seen.has(prompt)) {
      kept.unshift(run)
    }
    seen.add(prompt)
  }
  return kept
}

export async function scheduledPromptRecord(args: string[], ctx: StateContext): Promise<void> {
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
  const entry: JsonObject = {
    prompt: need(values.prompt, 'prompt'),
    runId: need(values['run-id'], 'run-id'),
    at: ctx.now(),
    outcome: need(values.outcome, 'outcome'),
    lap: parseLap(need(values.lap, 'lap')),
  }
  const next = need(values.next, 'next')
  if (values.pr) {
    entry.pr = values.pr
  }
  const state = await loadState(ctx.dir)
  const prompts = objectField(state, 'scheduledPrompts')
  const runs = dropLegacyRuns(arrayField(prompts, 'runs', 'scheduledPrompts.runs'))
  runs.push(entry)
  prompts.runs = pruneRuns(runs, ctx.history)
  setNext(prompts, next, values['next-lap'], 'next-lap')
  await saveState(ctx.dir, state)
  ctx.print({ recorded: entry, next, lap: prompts.lap ?? null })
}

/** Print this sweep's rotation plan for the given prompt entries; writes nothing. */
export async function scheduledPromptPlan(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { entry: TEXTS, budget: TEXT } })
  const budget = values.budget === undefined ? undefined : parseCount(values.budget, 'budget')
  const prompts = objectField(await loadState(ctx.dir), 'scheduledPrompts')
  const next = prompts.next
  const plan = planPrompts({
    entries: values.entry ?? [],
    next: typeof next === 'string' ? next : undefined,
    lap: typeof prompts.lap === 'number' ? prompts.lap : undefined,
    runs: arrayField(prompts, 'runs', 'scheduledPrompts.runs'),
    quota: ctx.quota,
    ...(budget === undefined ? {} : { budget }),
  })
  ctx.print(plan ?? { next: null, lap: null, window: [], after: null, select: [] })
}

export async function scheduledPromptNext(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { next: TEXT, lap: TEXT } })
  const next = need(values.next, 'next')
  const state = await loadState(ctx.dir)
  const prompts = objectField(state, 'scheduledPrompts')
  if (Array.isArray(prompts.runs)) {
    prompts.runs = dropLegacyRuns(prompts.runs)
  }
  setNext(prompts, next, values.lap, 'lap')
  await saveState(ctx.dir, state)
  ctx.print({ next, lap: prompts.lap ?? null })
}
