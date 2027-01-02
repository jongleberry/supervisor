import { parseClassifiersData, type ClassifiersInput } from './run-check.js'
import { readFile } from 'node:fs/promises'
import { FactsError } from '../lib/gh-api.js'
import type { PullFacts } from './facts.js'
import type { EvaluationInput } from './types.js'
import { isObject } from '../lib/json.js'

export async function readJson(path: string, what: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch (err) {
    throw new FactsError(`Cannot read ${what} JSON: ${(err as Error).message}`, { cause: err })
  }
}

const COLLECTED_KEYS = ['pull', 'readiness', 'blockers'] as const

/**
 * A written input, or one that --print-input printed. A printed one carries the head, whether
 * pr-shepherd would merge it, and the blockers; they must hold a merge on replay as they do
 * live, so it needs all three. An input from before pr-shepherd, with `checks`, is refused.
 */
export async function readInput(path: string): Promise<EvaluationInput | PullFacts> {
  const raw = await readJson(path, 'input')
  if (!isObject(raw) || !Array.isArray(raw.changedFiles)) {
    throw new FactsError('Input JSON must be an object with a changedFiles array')
  }
  if ('checks' in raw) {
    throw new FactsError(
      'This input has the old checks key: print it again with --print-input, which now carries readiness',
    )
  }
  if (COLLECTED_KEYS.some((key) => key in raw)) {
    const whole = isObject(raw.pull) && isObject(raw.readiness) && Array.isArray(raw.blockers)
    if (!whole) throw new FactsError('A printed input needs pull, readiness and blockers together')
    if (typeof (raw.readiness as { ready?: unknown }).ready !== 'boolean') {
      throw new FactsError('A printed input needs readiness.ready as true or false')
    }
  }
  return raw as unknown as EvaluationInput | PullFacts
}

/** The classifier results a file holds, checked. */
export async function readClassifiers(path: string): Promise<ClassifiersInput> {
  return parseClassifiersData(await readJson(path, 'classifiers'))
}
