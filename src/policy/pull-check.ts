import { evaluatePolicies } from './evaluate.js'
import type { Readiness } from './facts-readiness.js'
import type { PullFacts } from './facts.js'
import { appliedShadowRules, markShadowRules } from './shadow.js'
import type { ClassifierResult, EvaluationResult, NextStep, PolicyFile } from './types.js'

/** The policy's evaluation of one head, with the next step also held by pr-shepherd's answer. */
export interface PullCheckResult extends EvaluationResult {
  pull: PullFacts['pull']
  readiness: Readiness
  blockers: string[]
  /** The classifier results the evaluation was given; empty when it was given none. */
  classifiers: Record<string, ClassifierResult>
  /** What the policy alone says, before pr-shepherd's answer and the blockers. */
  policyNextStep: NextStep
}

function shepherdReason(readiness: Readiness): string {
  const why = readiness.summary ? `: ${readiness.summary}` : ''
  return `pr-shepherd says "${readiness.action}", so the head is not ready to merge${why}`
}

function resultOf(result: EvaluationResult, nextStep: NextStep, facts: PullFacts): PullCheckResult {
  return {
    ...result,
    nextStep,
    pull: facts.pull,
    readiness: facts.readiness,
    blockers: facts.blockers,
    classifiers: facts.classifiers ?? {},
    policyNextStep: result.nextStep,
  }
}

function settle(result: EvaluationResult, facts: PullFacts): PullCheckResult {
  let nextStep = result.nextStep
  if (facts.blockers.length > 0) {
    nextStep = { action: 'escalate', reason: facts.blockers.join('; ') }
  } else if (nextStep.action === 'merge' && !facts.readiness.ready) {
    nextStep = { action: 'shepherd', reason: shepherdReason(facts.readiness) }
  }
  return resultOf(result, nextStep, facts)
}

/**
 * Evaluate collected facts. A blocker always escalates. A merge the policy allows waits for
 * pr-shepherd: unless it would merge the head, the next step is to run it. CI stays outside the
 * policy itself, and a pending check needs no person.
 *
 * A rule whose `purpose` is in `shadowRules` does not enforce its approval. The head is judged with
 * that approval ignored first, so a merge the enforcing rules allow stands. Only when that does not merge and the
 * head would merge with the shadow rules in force is the next step `shadow`, which names them.
 */
export function checkPull(
  policies: PolicyFile[],
  facts: PullFacts,
  shadowRules: readonly string[] = [],
): PullCheckResult {
  if (shadowRules.length === 0) return settle(evaluatePolicies(policies, facts), facts)
  const enforcing = settle(evaluatePolicies(markShadowRules(policies, shadowRules), facts), facts)
  if (enforcing.nextStep.action === 'merge') return enforcing
  const full = evaluatePolicies(policies, facts)
  const trial = settle(full, facts)
  if (full.authorOnlyWarnings.length > 0) return enforcing
  // The enforcing pass sees only the shadowed files as uncovered, so it escalates before the review
  // or classifiers the shadow rule waits on are asked for. Neither step merges.
  const gathering =
    trial.nextStep.action === 'request_review' || trial.nextStep.action === 'collect_classifiers'
  if (gathering && enforcing.nextStep.action === 'escalate') return trial
  if (trial.nextStep.action !== 'merge') return enforcing
  const rules = appliedShadowRules(full, shadowRules)
  const reason = `Shadow rule ${rules.map((rule) => `'${rule}'`).join(', ')} would have merged it; it is not enforcing yet`
  return { ...trial, nextStep: { action: 'shadow', rules, reason } }
}
