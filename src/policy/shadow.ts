import type { EvaluationResult, PolicyFile } from './types.js'

/**
 * The policies with each shadowed rule marked, so the evaluator ignores its approval and nothing
 * else: its seats, its overrides that hold or block, and a condition it cannot read still count.
 * Shadowing a rule that holds paths for a person, an always-human rule included, changes nothing.
 */
export function markShadowRules(
  policies: PolicyFile[],
  shadowRules: readonly string[],
): PolicyFile[] {
  const shadow = new Set(shadowRules)
  return policies.map((policy) => ({
    ...policy,
    rules: policy.rules.map((rule) =>
      shadow.has(rule.purpose) ? { ...rule, shadow: true } : rule,
    ),
  }))
}

/** The shadow rules the evaluation applied to a changed file, each once, in the order applied. */
export function appliedShadowRules(
  result: EvaluationResult,
  shadowRules: readonly string[],
): string[] {
  const shadow = new Set(shadowRules)
  const applied = new Set<string>()
  for (const file of result.files) {
    for (const rule of file.rules) if (shadow.has(rule.purpose)) applied.add(rule.purpose)
  }
  return [...applied]
}
