import { alwaysHumanHits } from './human-rules.js'
import { parseDiff } from './parse.js'
import { tradeoffHits } from './tradeoff-rules.js'
import { CHECKS, type CheckName, type Hit } from './types.js'

export { CHECKS, type CheckName, type Hit, type HitAnswer } from './types.js'
export { HIT_PREFIX, hitHash, hitInputText, hitKey, uncertainOf } from './hit-input.js'

/** Runs the named checks (all by default) over a unified diff. */
export function scanDiff(diff: string, checks: readonly CheckName[] = CHECKS): Hit[] {
  const files = parseDiff(diff)
  return [
    ...(checks.includes('always-human') ? alwaysHumanHits(files) : []),
    ...(checks.includes('tradeoff') ? tradeoffHits(files) : []),
  ]
}

const LABEL: Record<CheckName, string> = {
  'always-human': 'always-human',
  tradeoff: 'flake-fix trade-off',
}

/** One hit as one line: the check, the rule, the file and line, and the changed line. */
export function formatHit(hit: Hit): string {
  const place = hit.line === undefined ? hit.file : `${hit.file}:${hit.line}`
  return `${LABEL[hit.check]}: ${hit.rule}: ${place}${hit.text ? `: ${hit.text}` : ''}`
}

const MAX_BLOCKERS = 10

/** One hit with its answer, as `supervisor diff-check` prints it. */
export const formatAnswered = (hit: Hit): string => `${formatHit(hit)} [${hit.answer}]`

/**
 * The escalating hits as pull request blockers, which escalate whatever the policy says; extra hits
 * are counted. An uncertain hit is no blocker: a classifier is asked about it.
 */
export function hitBlockers(hits: readonly Hit[]): string[] {
  const proved = hits.filter((hit) => hit.answer === 'escalate')
  const blockers = proved.slice(0, MAX_BLOCKERS).map(formatHit)
  if (proved.length > MAX_BLOCKERS) {
    blockers.push(`and ${proved.length - MAX_BLOCKERS} more diff hits`)
  }
  return blockers
}
