import type { PullCheckResult } from './pull-check.js'

/**
 * Turns a `collect_classifiers` step into `escalate` when any classifier it waits on was declared
 * unavailable (no eligible read-only classifier agent exists to answer it). Collecting again would
 * ask for the same missing answer forever. Any other step, and a wait on classifiers that can still
 * be answered, is left as it is. A person decides, so this never widens merge authority.
 */
export function escalateUnavailable(
  result: PullCheckResult,
  unavailable: readonly string[],
): PullCheckResult {
  const { nextStep } = result
  if (nextStep.action !== 'collect_classifiers') return result
  const stuck = nextStep.missing.filter((name) => unavailable.includes(name))
  if (stuck.length === 0) return result
  const reason = `No eligible read-only classifier agent can answer ${stuck.join(', ')}, so it will never have a result: a person must decide`
  return { ...result, nextStep: { action: 'escalate', reason } }
}
