import type { EvaluationResult, PolicyFile, PolicyOverride, PolicyRule } from './types.js'

/** An override that approves is held at `comments`, so it can still restrict and no longer allows. */
function withoutApproval(override: PolicyOverride): PolicyOverride {
  if (override.verdict?.claude !== 'approves') return override
  return { ...override, verdict: { ...override.verdict, claude: 'comments' } }
}

/**
 * What a shadowed rule enforces: nothing that allows a merge. A rule whose own verdict approves is
 * taken out. A rule that holds paths for a person stays, with any approving override held at
 * `comments`, so shadowing never loosens a restriction, always-human rules included.
 */
function enforcing(rule: PolicyRule): PolicyRule | null {
  if (rule.verdict?.claude === 'approves') return null
  return { ...rule, override: rule.override.map(withoutApproval) }
}

/** The policies with each shadowed rule's approval taken out: what enforces today. */
export function withoutShadowRules(
  policies: PolicyFile[],
  shadowRules: readonly string[],
): PolicyFile[] {
  const shadow = new Set(shadowRules)
  return policies.map((policy) => ({
    ...policy,
    rules: policy.rules.flatMap((rule) => {
      if (!shadow.has(rule.purpose)) return [rule]
      const kept = enforcing(rule)
      return kept ? [kept] : []
    }),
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
