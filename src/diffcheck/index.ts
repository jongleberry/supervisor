import { splitExcluded, type AlwaysHumanExclusion } from './exclusions.js'
import { alwaysHumanHits, isPinnedActionsOnly } from './human-rules.js'
import { parseDiff } from './parse.js'
import { tradeoffHits } from './tradeoff-rules.js'
import { CHECKS, type CheckName, type Hit } from './types.js'

export { CHECKS, type CheckName, type Hit, type HitAnswer } from './types.js'
export { EXEMPTABLE_RULES, type AlwaysHumanExclusion } from './exclusions.js'
export {
  FILE_PREFIX,
  REMOVAL_PREFIX,
  RUN_PREFIX,
  hitHash,
  hitInputText,
  hitKey,
  isHitKey,
  uncertainOf,
} from './hit-input.js'

/** The repository a diff belongs to and the carve-outs that apply to its always-human content hits. */
export interface ExclusionScope {
  repository: string
  exclusions: readonly AlwaysHumanExclusion[]
}

/**
 * Runs the named checks (all by default) over a unified diff. With a scope, always-human hits that
 * one of its exclusions covers are returned apart as `excluded`, so they can be listed and audited.
 */
export function scanDiffDetailed(
  diff: string,
  checks: readonly CheckName[] = CHECKS,
  scope?: ExclusionScope,
): { hits: Hit[]; excluded: Hit[]; pinnedActionsOnly: boolean } {
  const files = parseDiff(diff)
  const human = checks.includes('always-human') ? alwaysHumanHits(files) : []
  const split = scope ? splitExcluded(human, scope.repository, scope.exclusions) : undefined
  return {
    hits: [
      ...(split ? split.hits : human),
      ...(checks.includes('tradeoff') ? tradeoffHits(files, diff) : []),
    ],
    excluded: split ? split.excluded : [],
    pinnedActionsOnly: isPinnedActionsOnly(files),
  }
}

/** Runs the named checks (all by default) over a unified diff. */
export function scanDiff(diff: string, checks: readonly CheckName[] = CHECKS): Hit[] {
  return scanDiffDetailed(diff, checks).hits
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
