import { isObject, type Json, type JsonObject } from '../lib/json.js'
import { checkCount } from './context.js'
import { planPrompts, type PromptPlan } from './prompt-plan.js'
import { arrayField, loadState, objectField, updateState } from './store.js'

/** One finished run of a scheduled prompt. */
export interface PromptRun {
  /** `<owner>/<repo>:<path>` */
  prompt: string
  runId: string
  outcome: string
  /** The rotation lap this run belongs to. */
  lap: number
  /** The pull request it opened. */
  pr?: string | undefined
}

/** The prompt the rotation is on. */
export interface NextPrompt {
  next: string
  /** The lap it is on; left out, the plan derives it from the stored runs. */
  lap?: number | undefined
}

/** A plan for a list with no prompts in it. */
export type EmptyPlan = { next: null; lap: null; window: []; after: null; select: [] }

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
 * since it belonged to the old `next`; the plan then derives the lap from the runs.
 */
function setNext(prompts: JsonObject, { next, lap }: NextPrompt): { next: string; lap: Json } {
  prompts.next = next
  if (lap === undefined) {
    delete prompts.lap
  } else {
    prompts.lap = lap
  }
  return { next, lap: lap ?? null }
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

/** Record a run and the prompt that is next, keeping the last `history` runs. */
export async function recordPromptRun(
  dir: string,
  run: PromptRun,
  next: NextPrompt,
  history: number,
  now: () => string,
): Promise<{ recorded: JsonObject; next: string; lap: Json }> {
  checkCount(history, 'history')
  return await updateState(dir, (state) => {
    const recorded: JsonObject = {
      prompt: run.prompt,
      runId: run.runId,
      at: now(),
      outcome: run.outcome,
      lap: run.lap,
      ...(run.pr ? { pr: run.pr } : {}),
    }
    const prompts = objectField(state, 'scheduledPrompts')
    const runs = dropLegacyRuns(arrayField(prompts, 'runs', 'scheduledPrompts.runs'))
    runs.push(recorded)
    prompts.runs = pruneRuns(runs, history)
    return { recorded, ...setNext(prompts, next) }
  })
}

/** This sweep's rotation plan for the given prompts, from the stored runs; writes nothing. */
export async function planPromptRuns(
  dir: string,
  input: { entries: string[]; quota: number; budget?: number | undefined },
): Promise<PromptPlan | EmptyPlan> {
  checkCount(input.quota, 'quota')
  if (input.budget !== undefined) checkCount(input.budget, '--budget')
  const prompts = objectField(await loadState(dir), 'scheduledPrompts')
  const plan = planPrompts({
    entries: input.entries,
    next: typeof prompts.next === 'string' ? prompts.next : undefined,
    lap: typeof prompts.lap === 'number' ? prompts.lap : undefined,
    runs: arrayField(prompts, 'runs', 'scheduledPrompts.runs'),
    quota: input.quota,
    budget: input.budget,
  })
  return plan ?? { next: null, lap: null, window: [], after: null, select: [] }
}

/** Set the next scheduled prompt and its lap. */
export async function setNextPrompt(
  dir: string,
  next: NextPrompt,
): Promise<{ next: string; lap: Json }> {
  return await updateState(dir, (state) => {
    const prompts = objectField(state, 'scheduledPrompts')
    if (Array.isArray(prompts.runs)) {
      prompts.runs = dropLegacyRuns(prompts.runs)
    }
    return setNext(prompts, next)
  })
}
