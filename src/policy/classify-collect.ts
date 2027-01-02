import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { reviewerFromConfig } from '../config/policy.js'
import { checkAnswer } from './classifier-answer.js'
import { readHead, readReviews } from './classify-gh.js'
import {
  readManifest,
  REFUSED,
  resultKey,
  type Manifest,
  type ManifestEntry,
} from './classify-manifest.js'
import type { ClassifyDeps } from './classify-prepare.js'
import { mapFinalReview } from './code-review.js'
import type { ClassifierResult } from './types.js'

export interface CollectRequest {
  /** The directory `prepareClassifiers` wrote. */
  out: string
  /** The trusted final reviewer; the supervisor config's `finalReview.reviewer` when not given. */
  reviewer?: string | undefined
  /** Called with each missing result as it is found, so they are known when a later step throws. */
  onMissing?: ((missing: MissingResult) => void) | undefined
}

/** A classifier without a usable answer, and why. */
export interface MissingResult {
  key: string
  reason: string
}

/** The classifiers file, or why the results are void: the pull request has a new head. */
export type CollectOutcome = { missing: MissingResult[] } & ({ file: string } | { moved: string })

type Results = Record<string, ClassifierResult>

/** Why the results are void, when the pull request has a new head. */
async function headMoved(
  pull: Manifest['pull'],
  { runProcess }: ClassifyDeps,
): Promise<string | undefined> {
  const current = await readHead(runProcess, pull.repository, pull.number)
  if (current === pull.head) return undefined
  return `${pull.repository}#${pull.number} moved from ${pull.head} to ${current}: the results are void.`
}

/** Whether a refused reply left its marker: the answer was attempted and was not allowed. */
const wasRefused = (entry: { answer: string }): Promise<boolean> =>
  readFile(`${entry.answer}${REFUSED}`, 'utf8').then(
    () => true,
    () => false,
  )

/**
 * Adds the entry's result, or returns why it has none. A hit with no allowed answer (a refused reply,
 * an answer file that does not check, or no answer file) gets an `error` result, which escalates it.
 * Any other classifier with no answer gets no result, so the check asks for it again.
 */
async function collectOne(entry: ManifestEntry, results: Results): Promise<string | undefined> {
  if ('error' in entry) {
    if (entry.oversized)
      results[resultKey(entry)] = { status: 'error', oversized: true, reason: entry.error }
    return entry.error
  }
  const unusable = (reason: string): string => {
    if (entry.key) results[entry.key] = { status: 'error', reason }
    return reason
  }
  // The marker wins over an answer file: a refused reply after an accepted one escalates.
  if (await wasRefused(entry)) return unusable('its reply was refused')
  let text: string
  try {
    text = await readFile(entry.answer, 'utf8')
  } catch {
    return unusable('there is no answer file')
  }
  const result = checkAnswer(entry.outputs, text)
  if (typeof result === 'string') return unusable(result)
  results[resultKey(entry)] = result
  return undefined
}

/**
 * Checks every answer, maps the trusted reviewer's final review of the head to
 * `claude/code_review` when a policy names it, and writes `classifiers.json`. Nothing is written
 * when the pull request has a new head.
 */
export async function collectClassifiers(
  request: CollectRequest,
  deps: ClassifyDeps,
): Promise<CollectOutcome> {
  const { pull, classifiers, codeReview } = await readManifest(request.out)
  const missing: MissingResult[] = []
  const miss = (key: string, reason: string): void => {
    missing.push({ key, reason })
    request.onMissing?.({ key, reason })
  }
  const early = await headMoved(pull, deps)
  if (early) return { missing, moved: early }
  const results: Results = {}
  for (const entry of classifiers) {
    const reason = await collectOne(entry, results)
    if (reason) miss(resultKey(entry), reason)
  }
  if (codeReview === true) {
    const key = 'claude/code_review'
    const reviewer = request.reviewer ?? (await reviewerFromConfig(deps.env, deps.cwd))
    if (reviewer) {
      const reviews = await readReviews(deps.runProcess, pull.repository, pull.number)
      const moved = await headMoved(pull, deps)
      if (moved) return { missing, moved }
      const mapped = mapFinalReview(reviews, pull.head, reviewer)
      if (typeof mapped === 'string') miss(key, mapped)
      else results[key] = mapped
    } else {
      miss(key, 'no trusted reviewer configured (pass --reviewer or set finalReview.reviewer)')
    }
  }
  const file = join(request.out, 'classifiers.json')
  // The head goes in the file, so `policy check` refuses the results for any other head.
  await writeFile(file, `${JSON.stringify({ pull, ...results }, null, 2)}\n`)
  return { missing, file }
}
