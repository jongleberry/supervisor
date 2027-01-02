import type { RunProcess } from '../state/process.js'
import { auditCompletion } from './completion-audit.js'
import { parseDiffSurfaces } from './diff-surfaces.js'
import { parseDispositions } from './issue-audit.js'
import type { RouteParser } from './routes.js'
import { fixedGit, readPullDiff } from '../pulldiff/index.js'
import { withRemovedScripts } from './package-scripts.js'
import { buildSearchTerms, searchIssues, supersessionErrors } from './supersession.js'

/** The rule ids of the completion audits, apart from the synchronous `VALIDATOR_RULE_IDS`. */
export const AUDIT_RULE_IDS = ['issue-supersession', 'milestone-completion'] as const
export type AuditRuleId = (typeof AUDIT_RULE_IDS)[number]

export interface PrAudit {
  errors: Array<{ rule: AuditRuleId; message: string }>
  advisories: string[]
  warnings: string[]
}

export interface PrAuditOptions {
  /** Reads route paths from removed files; the App Router layout by default. */
  route?: RouteParser
  /** The most open siblings that count as completing a milestone or project. */
  limit?: number
  /** The repository's checkout; without one the diff is read in supervisor's own clone. */
  repoDir?: string | undefined
  env?: Record<string, string | undefined>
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
  { route, limit, repoDir, env = {} }: PrAuditOptions = {},
): Promise<PrAudit> {
  const dispositions = parseDispositions(body, repository)
  const result: PrAudit = { errors: [], advisories: [], warnings: [] }
  try {
    const read = await readPullDiff(run, { repository, pr, repoDir, env })
    const surfaces = await withRemovedScripts(
      fixedGit(run),
      parseDiffSurfaces(read.diff, route),
      read.baseSha,
      read.headSha,
      read.tree,
    )
    result.warnings.push(...surfaces.warnings)
    const found = await searchIssues(run, repository, buildSearchTerms(surfaces))
    result.warnings.push(...found.warnings)
    const hits = found.hits
    for (const message of supersessionErrors(hits, dispositions, repository)) {
      result.errors.push({ rule: 'issue-supersession', message })
    }
  } catch (error) {
    result.warnings.push(`Supersession search failed: ${(error as Error).message}`)
  }
  const completion = await auditCompletion(run, repository, pr, dispositions, limit)
  for (const message of completion.errors) {
    result.errors.push({ rule: 'milestone-completion', message })
  }
  result.advisories.push(...completion.advisories)
  result.warnings.push(...completion.warnings)
  return result
}

/** The create-time hint: open issues that the local branch diff may supersede. Never blocks. */
export async function adviseSupersession(
  run: RunProcess,
  repository: string,
  base: string,
  head: string,
  cwd: string,
  route?: RouteParser,
): Promise<string[]> {
  try {
    const done = await run('git', ['diff', `${base}...${head}`], { cwd })
    if (done.code !== 0) {
      return [`Supersession search failed: git diff exited ${done.code}`]
    }
    const surfaces = await withRemovedScripts(
      run,
      parseDiffSurfaces(done.stdout, route),
      base,
      head,
      cwd,
    )
    const terms = buildSearchTerms(surfaces)
    const found = await searchIssues(run, repository, terms)
    const hits = found.hits
    const warnings = [...surfaces.warnings, ...found.warnings].map((w) => `warning: ${w}`)
    if (hits.length === 0) return warnings
    return [
      ...warnings,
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
