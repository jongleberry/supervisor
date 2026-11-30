import type { EvaluationResult, PolicyFile } from './types.js'

/** The policies with every rule whose `purpose` is shadowed taken out: what enforces today. */
export function withoutShadowRules(
  policies: PolicyFile[],
  shadowRules: readonly string[],
): PolicyFile[] {
  const shadow = new Set(shadowRules)
  return policies.map((policy) => ({
    ...policy,
    rules: policy.rules.filter((rule) => !shadow.has(rule.purpose)),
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
