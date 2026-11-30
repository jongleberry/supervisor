import type { RunProcess } from '../state/process.js'
import { readClosingIssues } from './closing-issues.js'
import { parseDispositions } from './issue-audit.js'
import type { OpenPull } from './ownership.js'
import { applyIssueTaxonomy } from './taxonomy.js'

/** One way a pull request's milestone or project differs from an issue it closes. */
export interface Drift {
  kind: 'milestone' | 'project'
  /** The closing issue as `owner/repo#N`. */
  issue: string
  expected: string
  /** What the pull request carries instead; null when it carries nothing. */
  actual: string | null
}

export interface DriftReport {
  drift: Drift[]
  warnings: string[]
  /** The milestone and projects written to the pull request, when writing was asked for. */
  applied: { milestone: string | null; projects: string[] } | null
}

/**
 * Compares a pull request with the open milestone and open projects of the issues its
 * description closes. A milestone is compared only for an issue in the pull request's own
 * repository, since a milestone number means nothing in another one. With `apply`, only what
 * is missing is added: a pull request that carries a different milestone is reported, never
 * overwritten.
 */
export async function pullDrift(
  run: RunProcess,
  pull: OpenPull,
  apply: boolean,
): Promise<DriftReport> {
  const warnings: string[] = []
  const dispositions = parseDispositions(pull.body, pull.repository)
  const { issues } = await readClosingIssues(run, dispositions, warnings)
  const drift: Drift[] = []
  const addProjects = new Map<string, string>()
  let addMilestone: { number: number; title: string } | null = null
  for (const { repo, number, context } of issues) {
    const issue = `${repo}#${number}`
    const sameRepo = repo.toLowerCase() === pull.repository.toLowerCase()
    const { milestone } = context
    if (sameRepo && milestone?.open && milestone.number !== pull.milestone?.number) {
      drift.push({
        kind: 'milestone',
        issue,
        expected: milestone.title,
        actual: pull.milestone?.title ?? null,
      })
      if (pull.milestone === null) addMilestone ??= milestone
    }
    // Without the pull request's projects, project drift is unknown, not absent.
    for (const project of pull.projects === null ? [] : context.projects) {
      if (!project.open || pull.projects!.some((p) => p.id === project.id)) continue
      drift.push({ kind: 'project', issue, expected: project.title, actual: null })
      addProjects.set(project.id, project.title)
    }
  }
  const projects = [...addProjects].map(([id, title]) => ({ id, title }))
  if (!apply || (addMilestone === null && projects.length === 0)) {
    return { drift, warnings, applied: null }
  }
  await applyIssueTaxonomy(run, pull.repository, pull.number, pull.nodeId, {
    milestone: addMilestone,
    projects,
  })
  return {
    drift,
    warnings,
    applied: {
      milestone: (addMilestone as { title: string } | null)?.title ?? null,
      projects: projects.map((p) => p.title),
    },
  }
}
