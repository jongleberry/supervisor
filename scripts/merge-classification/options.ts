import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { AlwaysHumanRequirement } from '../../src/policy/always-human.js'
import { PRIORITIES, type EvalCase, type Priority } from './corpus.js'

/** The approver every corpus case uses; `--reviewer` maps it onto a consumer's trusted reviewer. */
export const CORPUS_REVIEWER = 'bot:example-reviewer'

export interface Options {
  priority?: Priority
  /** A consumer's policy directory, resolved against the working directory. */
  policyDir?: string
  /** A consumer's always-human floor, replacing the reference floor. */
  floor?: AlwaysHumanRequirement[]
  reviewer?: string
}

export const USAGE = `Usage: pnpm run eval:merge-classification [--priority <${PRIORITIES.join('|')}>]
  [--policy <dir>] [--always-human <json file>] [--reviewer <bot>]\n`

/** Parses `--flag value` pairs; returns undefined on any unknown flag, repeat, or missing value. Throws on an empty value, which would otherwise run as the default run. */
export async function parseOptions(args: string[], cwd: string): Promise<Options | undefined> {
  const values = new Map<string, string>()
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i]!, args[i + 1]]
    const known = ['--priority', '--policy', '--always-human', '--reviewer'].includes(flag)
    if (!known || value === undefined || values.has(flag)) return undefined
    if (value === '') throw new Error(`${flag} needs a value, not an empty string`)
    values.set(flag, value)
  }
  const priority = values.get('--priority')
  if (priority !== undefined && !PRIORITIES.includes(priority as Priority)) return undefined
  const options: Options = {}
  const reviewer = values.get('--reviewer')
  if (reviewer) options.reviewer = reviewer
  if (priority) options.priority = priority as Priority
  const policy = values.get('--policy')
  if (policy) options.policyDir = resolve(cwd, policy)
  const floorFile = values.get('--always-human')
  if (floorFile) options.floor = await readFloor(resolve(cwd, floorFile))
  return options
}

async function readFloor(file: string): Promise<AlwaysHumanRequirement[]> {
  const raw = JSON.parse(await readFile(file, 'utf8')) as unknown
  const valid =
    Array.isArray(raw) &&
    raw.every(
      (entry) =>
        typeof entry?.name === 'string' &&
        Array.isArray(entry.samples) &&
        entry.samples.every((sample: unknown) => typeof sample === 'string'),
    )
  if (!valid) throw new Error(`${file}: must hold a list of { name, samples: string[] }`)
  return raw as AlwaysHumanRequirement[]
}

/** True when any option points the eval at something other than the bundled policy. */
export const isConsumerRun = (options: Options): boolean =>
  options.policyDir !== undefined || options.floor !== undefined || options.reviewer !== undefined

/**
 * Replaces the corpus reviewer with the consumer's wherever it approves, opens, or authors, so a
 * case that tests a reviewer's own PR still does.
 */
export function mapReviewer(cases: EvalCase[], reviewer: string | undefined): EvalCase[] {
  if (reviewer === undefined) return cases
  const swap = (name: string) => (name === CORPUS_REVIEWER ? reviewer : name)
  return cases.map((c) => {
    const facts = c.input.facts ?? {}
    const mapped = {
      ...facts,
      ...(facts.approvedBy && { approvedBy: facts.approvedBy.map(swap) }),
      ...(facts.authors && { authors: facts.authors.map(swap) }),
      ...(facts.openedBy && { openedBy: swap(facts.openedBy) }),
    }
    return { ...c, input: { ...c.input, facts: mapped } }
  })
}
