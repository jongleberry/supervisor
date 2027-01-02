import { resolvePrAudit } from './audit-settings.js'
import type { PrDeps } from './deps.js'
import { readPull } from './github.js'
import { auditPr, type PrAudit } from './pr-audit.js'
import { removeProvenanceSection } from './provenance-section.js'

/** Advisories and warnings as a result holds them: each key only when there is one to report. */
export interface PrNotes {
  advisories?: string[]
  warnings?: string[]
}

export function auditNotes(audit: PrAudit, writeWarnings: string[] = []): PrNotes {
  const warnings = [...writeWarnings, ...audit.warnings]
  return {
    ...(audit.advisories.length > 0 ? { advisories: audit.advisories } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** Audits `body` as the description of an open pull request, with the configured settings. */
export async function auditDescription(
  repository: string,
  pr: number,
  body: string,
  deps: PrDeps,
): Promise<PrAudit> {
  const settings = await resolvePrAudit(deps.env, deps.cwd, repository)
  return await auditPr(deps.runProcess, repository, pr, removeProvenanceSection(body), settings)
}

/** Audits a pull request with the description that it has on GitHub. Writes nothing. */
export async function auditPullRequest(
  repository: string,
  pr: number,
  deps: PrDeps,
): Promise<PrAudit> {
  const pull = await readPull(deps.runProcess, repository, pr)
  return await auditDescription(repository, pr, pull.body, deps)
}
