import type { RunProcess } from '../state/process.js'
import { auditCompletion } from './completion-audit.js'
import { parseDiffSurfaces } from './diff-surfaces.js'
import { parseDispositions } from './issue-audit.js'
import {
  buildSearchTerms,
  readPrDiff,
  searchIssues,
  supersessionErrors,
  withRemovedScripts,
} from './supersession.js'

/** The rule ids of the completion audits, apart from the synchronous `VALIDATOR_RULE_IDS`. */
export const AUDIT_RULE_IDS = ['issue-supersession', 'milestone-completion'] as const
export type AuditRuleId = (typeof AUDIT_RULE_IDS)[number]

export interface PrAudit {
  errors: Array<{ rule: AuditRuleId; message: string }>
  advisories: string[]
  warnings: string[]
}

/**
 * Audits an existing PR's description against live GitHub state: open issues its removals may
 * supersede and milestones it completes (errors), and projects it nearly completes (advisories).
 * A failed supersession search degrades to a warning; nothing is stored or closed.
 */
export async function auditPr(
  run: RunProcess,
  repository: string,
  pr: number,
  body: string,
): Promise<PrAudit> {
  const dispositions = parseDispositions(body, repository)
  const result: PrAudit = { errors: [], advisories: [], warnings: [] }
  try {
    const { diff, warnings } = await readPrDiff(run, repository, pr)
    result.warnings.push(...warnings)
    const surfaces = await withRemovedScripts(run, repository, pr, parseDiffSurfaces(diff))
    const hits = await searchIssues(run, repository, buildSearchTerms(surfaces))
    for (const message of supersessionErrors(hits, dispositions, repository)) {
      result.errors.push({ rule: 'issue-supersession', message })
    }
  } catch (error) {
    result.warnings.push(`Supersession search failed: ${(error as Error).message}`)
  }
  const completion = await auditCompletion(run, repository, dispositions)
  for (const message of completion.errors) {
    result.errors.push({ rule: 'milestone-completion', message })
  }
  result.advisories.push(...completion.advisories)
  return result
}

/** The create-time hint: open issues that the local branch diff may supersede. Never blocks. */
export async function adviseSupersession(
  run: RunProcess,
  repository: string,
  base: string,
  head: string,
  cwd: string,
): Promise<string[]> {
  try {
    const done = await run('git', ['diff', `${base}...${head}`], { cwd })
    if (done.code !== 0) return []
    const terms = buildSearchTerms(parseDiffSurfaces(done.stdout))
    const hits = await searchIssues(run, repository, terms)
    if (hits.length === 0) return []
    return [
      'Advisory: found potentially related open issues — check if any should appear under "## Related issues":',
      ...hits.map((hit) => `  #${hit.number}: ${hit.title}`),
    ]
  } catch (error) {
    return [`Supersession search failed: ${(error as Error).message}`]
  }
}

/** Renders an audit as the lines `supervisor pr audit` prints. */
export function formatAudit(audit: PrAudit): string[] {
  return [
    ...audit.errors.map((e) => `[${e.rule}] ${e.message}`),
    ...(audit.advisories.length > 0
      ? ['Project completion advisory (non-blocking, no disposition required):']
      : []),
    ...audit.advisories,
    ...audit.warnings.map((w) => `warning: ${w}`),
  ]
}
