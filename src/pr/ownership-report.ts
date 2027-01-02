import type { RunProcess } from '../lib/process.js'
import { listOpenPulls } from './ownership.js'
import type { PullOwner } from './provenance-section.js'
import { matchOwnership, type LiveSession } from './session-match.js'
import { pullDrift, type Drift } from './taxonomy-drift.js'

export interface OwnershipFinding {
  number: number
  title: string
  url: string
  ownership: 'stale' | 'unknown' | 'unowned' | 'live'
  owner: PullOwner | null
  drift: Drift[]
  applied: { milestone: string | null; projects: string[] } | null
}

export interface OwnershipReport {
  pulls: OwnershipFinding[]
  warnings: string[]
}

/**
 * Reports each open pull request whose owner is not a live session, or whose milestone or projects
 * differ from those of the issues it closes. It writes only to the pull requests in `applyTo`: it
 * adds their missing milestone and projects.
 */
export async function reportOwnership(
  run: RunProcess,
  repository: string,
  live: LiveSession[],
  applyTo: ReadonlySet<number> = new Set(),
): Promise<OwnershipReport> {
  const findings: OwnershipFinding[] = []
  const warnings: string[] = []
  const { pulls, projectsError } = await listOpenPulls(run, repository)
  if (projectsError !== null) {
    warnings.push(`project drift is unknown, the projects could not be read: ${projectsError}`)
  }
  for (const pull of pulls) {
    if (projectsError === null && pull.projects === null) {
      warnings.push(`project drift is unknown for #${pull.number}, it was not on the projects page`)
    }
    const report = await pullDrift(run, pull, applyTo.has(pull.number))
    const ownership = pull.owner === null ? 'unowned' : matchOwnership(pull.owner, live)
    warnings.push(...report.warnings)
    if (ownership === 'live' && report.drift.length === 0) continue
    const { number, title, url, owner } = pull
    const { drift, applied } = report
    findings.push({ number, title, url, ownership, owner, drift, applied })
  }
  return { pulls: findings, warnings }
}
