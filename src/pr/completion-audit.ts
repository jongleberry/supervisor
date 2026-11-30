import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { ghJson } from './gh-client.js'
import { issueKey, type Dispositions } from './issue-audit.js'
import { readIssueContext, type IssueContext } from './taxonomy.js'

/** A milestone or project with at most this many open siblings counts as being completed. */
export const DEFAULT_REMAINING_LIMIT = 3

// A milestone lists at most 100 open issues, and a project reads its first 100 items, which
// include closed issues, pull requests and drafts. Neither is paged, so a larger group can miss
// siblings. The milestone audit only fires when few remain, so a group that large is not near
// completion. A project page that is full (`hasNextPage`) may hold open issues past it, so the
// project advisory says nothing for it.
const LIST_LIMIT = '100'

const PROJECT_ITEMS_QUERY = `
query($project: ID!) {
  node(id: $project) {
    ... on ProjectV2 {
      items(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          content {
            __typename
            ... on Issue { number title url state repository { nameWithOwner } }
          }
        }
      }
    }
  }
}`.trim()

export interface ClosingIssue {
  repo: string
  number: number
  context: IssueContext
}

export interface CompletionAudit {
  errors: string[]
  advisories: string[]
  /** Reads that failed, so a clean audit is not mistaken for one that could not run. */
  warnings: string[]
}

function isScopeError(error: unknown): boolean {
  return /insufficient_scopes|required scopes|'project' scope/.test((error as Error).message)
}

function parseKey(key: string): [string, number] {
  const [repo, number] = key.split('#') as [string, string]
  return [repo, Number(number)]
}

/**
 * Resolves the issues the description closes. One that cannot be read is skipped with a
 * warning; a project read the token lacks the scope for only skips the project audit.
 */
async function readClosingIssues(
  run: RunProcess,
  dispositions: Dispositions,
  warnings: string[],
): Promise<{ issues: ClosingIssue[]; scopeError?: string }> {
  const issues: ClosingIssue[] = []
  let scopeError: string | undefined
  for (const key of dispositions.closes) {
    const [repo, number] = parseKey(key)
    try {
      const context = await readIssueContext(run, repo, number)
      if (context.state === 'OPEN') issues.push({ repo, number, context })
      const projectsError = context.projectsError
      if (projectsError && isScopeError(projectsError)) scopeError = projectsError.message
      else if (projectsError) {
        warnings.push(`Project completion check failed for ${key}: ${projectsError.message}`)
      }
    } catch (error) {
      warnings.push(`Closing issue ${key} could not be read: ${(error as Error).message}`)
      if (isScopeError(error)) scopeError = (error as Error).message
    }
  }
  return { issues, ...(scopeError !== undefined ? { scopeError } : {}) }
}

async function milestoneErrors(
  run: RunProcess,
  repository: string,
  issues: ClosingIssue[],
  dispositions: Dispositions,
  limit: number,
  warnings: string[],
): Promise<string[]> {
  const groups = new Map<string, { repo: string; title: string }>()
  for (const { repo, context } of issues) {
    if (context.milestone?.open) {
      groups.set(`${repo}\n${context.milestone.title}`, { repo, title: context.milestone.title })
    }
  }
  const errors: string[] = []
  for (const { repo, title } of groups.values()) {
    try {
      const raw = await ghJson(
        run,
        ['issue', 'list', '--repo', repo, '--milestone', title, '--state', 'open'].concat([
          '--limit',
          LIST_LIMIT,
          '--json',
          'number,title',
        ]),
        'issue list',
      )
      const open = (Array.isArray(raw) ? raw : []) as Array<{ number: number; title: string }>
      const left = open.filter((i) => !dispositions.closes.has(issueKey(repo, i.number)))
      if (left.length === 0 || left.length > limit) continue
      for (const sibling of left) {
        const key = issueKey(repo, sibling.number)
        if (dispositions.refs.has(key) || dispositions.keepOpen.has(key)) continue
        const ref = repo.toLowerCase() === repository.toLowerCase() ? '' : repo
        errors.push(
          `#${sibling.number} ("${sibling.title}") is an open sibling in milestone "${title}", which this PR is completing (≤ ${limit} issues remain). Add "Closes ${ref}#${sibling.number}", "Refs ${ref}#${sibling.number}" with an explanation and issue comment, or <!-- issue-audit: keep-open ${ref}#${sibling.number} because <classification>: <reason> --> if it should stay open.`,
        )
      }
    } catch (error) {
      // One failed milestone query reports nothing for that milestone; other groups still run.
      warnings.push(`Milestone completion check failed for "${title}": ${(error as Error).message}`)
    }
  }
  return errors
}

async function projectAdvisories(
  run: RunProcess,
  issues: ClosingIssue[],
  dispositions: Dispositions,
  limit: number,
  warnings: string[],
): Promise<string[]> {
  const projects = new Map<string, IssueContext['projects'][number]>()
  for (const { context } of issues) {
    for (const project of context.projects) if (project.open) projects.set(project.id, project)
  }
  const advisories: string[] = []
  for (const project of projects.values()) {
    try {
      const raw = await ghJson(
        run,
        ['api', 'graphql', '-f', `query=${PROJECT_ITEMS_QUERY}`, '-f', `project=${project.id}`],
        'api graphql',
      )
      const node = isObject(raw) && isObject(raw.data) ? raw.data.node : undefined
      const items = isObject(node) && isObject(node.items) ? node.items : undefined
      const nodes = items && Array.isArray(items.nodes) ? items.nodes : []
      if (isObject(items?.pageInfo) && items.pageInfo.hasNextPage === true) continue
      const left: string[] = []
      for (const item of nodes) {
        const c = isObject(item) && isObject(item.content) ? item.content : undefined
        if (c?.__typename !== 'Issue' || c.state !== 'OPEN') continue
        const repo = isObject(c.repository) ? String(c.repository.nameWithOwner) : ''
        if (dispositions.closes.has(issueKey(repo, String(c.number)))) continue
        left.push(
          `#${c.number} ("${c.title}") is still open in project "${project.title}" (${project.url}), which this change is nearly completing.`,
        )
      }
      if (left.length <= limit) advisories.push(...left)
    } catch (error) {
      if (isScopeError(error)) {
        return [`Project completion audit skipped: ${(error as Error).message}`]
      }
      warnings.push(
        `Project completion check failed for "${project.title}": ${(error as Error).message}`,
      )
    }
  }
  return advisories
}

/**
 * Audits the milestones and projects a description completes. Milestones block (errors);
 * projects only advise. A failed query degrades only its own group.
 */
export async function auditCompletion(
  run: RunProcess,
  repository: string,
  dispositions: Dispositions,
  limit: number = DEFAULT_REMAINING_LIMIT,
): Promise<CompletionAudit> {
  const warnings: string[] = []
  const { issues, scopeError } = await readClosingIssues(run, dispositions, warnings)
  const errors = await milestoneErrors(run, repository, issues, dispositions, limit, warnings)
  const advisories =
    scopeError !== undefined
      ? [`Project completion audit skipped: ${scopeError}`]
      : await projectAdvisories(run, issues, dispositions, limit, warnings)
  return { errors, advisories, warnings }
}
