import { classifierPatch } from '../diffcheck/types.js'
import { hitKey, type Hit } from '../diffcheck/index.js'
import { questionId, questionOf } from '../diffcheck/questions.js'
import { buildClassifierInput } from './classifier-input.js'
import type { ClassifierResult, NextStep } from './types.js'

/** An uncertain hit as the check reports it. */
export interface UncertainHit {
  key: string
  rule: string
  file: string
  text?: string
}

/** An uncertain hit cleared by its classifier. */
export interface ClearedHit extends UncertainHit {
  reason?: string
}

export function summarizeHit(hit: Hit): UncertainHit {
  const { rule, file, text } = hit
  return {
    key: hitKey(hit),
    rule,
    file,
    ...(text === undefined ? {} : { text }),
  }
}

/** The whole input for one uncertain hit's classifier. */
export function hitInput(hit: Hit): string {
  const question = questionOf(hitKey(hit))!
  return buildClassifierInput(questionId(question), question.def, hit[classifierPatch]!)
}

/** What the answers say about the uncertain hits. */
export interface HitJudgment {
  /** The keys of hits with no answer. */
  missing: string[]
  /** Why each hit with a refused answer escalates. */
  refused: string[]
  cleared: ClearedHit[]
}

const place = (hit: UncertainHit): string =>
  `"${hit.rule}" in ${hit.file}${hit.text ? ` ${hit.text}` : ''}`

/**
 * Judge each uncertain hit by the result under its key. A result for a key that is no current hit is
 * never read. Only found=no clears a hit.
 */
export function judgeHits(
  hits: readonly UncertainHit[],
  classifiers: Record<string, ClassifierResult>,
): HitJudgment {
  const judged: HitJudgment = { missing: [], refused: [], cleared: [] }
  for (const hit of hits) {
    const result = Object.hasOwn(classifiers, hit.key) ? classifiers[hit.key] : undefined
    if (result === undefined) {
      judged.missing.push(hit.key)
      continue
    }
    const answer = result.status === 'complete' ? result.outputs?.found : undefined
    if (answer === 'no') {
      judged.cleared.push({ ...hit, ...(result.reason ? { reason: result.reason } : {}) })
    } else if (answer === 'yes' || answer === 'unsure') {
      const why = result.reason ? `: ${result.reason}` : ''
      judged.refused.push(`The classifier answered "${answer}" to ${place(hit)}${why}`)
    } else {
      judged.refused.push(`The classifier gave no usable answer to ${place(hit)}`)
    }
  }
  return judged
}

/**
 * The next step the answers force, or undefined when they leave it alone. A refused hit escalates. A
 * hit with no answer asks for it, unless the step already escalates; the key joins any classifier the
 * step already waits on.
 */
export function hitStep(step: NextStep, judged: HitJudgment): NextStep | undefined {
  if (judged.refused.length > 0) return { action: 'escalate', reason: judged.refused.join('; ') }
  if (judged.missing.length === 0 || step.action === 'escalate') return undefined
  const already = step.action === 'collect_classifiers' ? step.missing : []
  return { action: 'collect_classifiers', missing: [...already, ...judged.missing] }
}
