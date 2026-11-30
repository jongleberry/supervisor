import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { ghJson } from './gh-client.js'
import { issueKey, type Dispositions } from './issue-audit.js'
import { isScopeError, readClosingIssues, type ClosingIssue } from './closing-issues.js'
import { prMention } from './pr-mention.js'
import type { IssueContext } from './taxonomy.js'

/** A milestone or project with at most this many open siblings counts as being completed. */
export const DEFAULT_REMAINING_LIMIT = 3

// A milestone lists at most 100 open issues (a full list is treated as unknown), and a project
// reads its first 100 items, which include closed issues, pull requests and drafts. Neither is
// paged, so a larger group can miss siblings; the milestone audit only fires when few remain, and
// a full project page (`hasNextPage`) may hold open issues past it, so that advisory stays silent.
const LIST_LIMIT = 100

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

export interface CompletionAudit {
  errors: string[]
  advisories: string[]
  /** Reads that failed, so a clean audit is not mistaken for one that could not run. */
  warnings: string[]
}

/** True when an issue has a comment naming this PR; a failed read warns and counts as none. */
async function commentsPr(
  run: RunProcess,
  repo: string,
  issue: number,
  pr: number,
  repository: string,
  warnings: string[],
): Promise<boolean> {
  try {
    const raw = await ghJson(
      run,
      ['api', `repos/${repo}/issues/${issue}/comments?per_page=${LIST_LIMIT}`],
      `api repos/${repo}/issues/${issue}/comments`,
    )
    const named = prMention(repository, repo, pr)
    return Array.isArray(raw) && raw.some((c) => isObject(c) && named.test(String(c.body ?? '')))
  } catch (error) {
    warnings.push(
      `Comments of ${repo}#${issue} could not be read, so its "Refs" was not counted: ${(error as Error).message}`,
    )
    return false
  }
}

async function milestoneErrors(
  run: RunProcess,
  repository: string,
  pr: number,
  issues: ClosingIssue[],
  dispositions: Dispositions,
  limit: number,
  warnings: string[],
): Promise<string[]> {
  const groups = new Map<string, { repo: string; title: string; number: number }>()
  for (const { repo, context } of issues) {
    if (context.milestone?.open) {
      const { title, number } = context.milestone
      groups.set(`${repo}\n${number}`, { repo, title, number })
    }
  }
  const errors: string[] = []
  for (const { repo, title, number } of groups.values()) {
    try {
      // Looked up by number: `gh issue list --milestone` reads an all-digit title as a number.
      const raw = await ghJson(
        run,
        ['api', `repos/${repo}/issues?milestone=${number}&state=open&per_page=${LIST_LIMIT}`],
        `api repos/${repo}/issues`,
      )
      if (!Array.isArray(raw)) {
        warnings.push(`Milestone completion check skipped for "${title}": unexpected response.`)
        continue
      }
      if (raw.length >= LIST_LIMIT) {
        warnings.push(
          `Milestone completion check skipped for "${title}": it has too many open issues to count.`,
        )
        continue
      }
      // The issues endpoint also returns pull requests.
      const open = raw.filter((i) => isObject(i) && !isObject(i.pull_request)) as Array<{
        number: number
        title: string
      }>
      const left = open.filter((i) => !dispositions.closes.has(issueKey(repo, i.number)))
      if (left.length === 0 || left.length > limit) continue
      for (const sibling of left) {
        const key = issueKey(repo, sibling.number)
        if (dispositions.keepOpen.has(key)) continue
        // `Refs` needs the issue comment too, so the issue records why it stays open.
        const refd = dispositions.refs.has(key)
        if (refd && (await commentsPr(run, repo, sibling.number, pr, repository, warnings)))
          continue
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
      if (!items || !Array.isArray(items.nodes)) {
        warnings.push(
          `Project completion check skipped for "${project.title}": unexpected response.`,
        )
        continue
      }
      const nodes = items.nodes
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
  pr: number,
  dispositions: Dispositions,
  limit: number = DEFAULT_REMAINING_LIMIT,
): Promise<CompletionAudit> {
  const warnings: string[] = []
  const { issues, scopeError } = await readClosingIssues(run, dispositions, warnings)
  const errors = await milestoneErrors(run, repository, pr, issues, dispositions, limit, warnings)
  const advisories =
    scopeError !== undefined
      ? [`Project completion audit skipped: ${scopeError}`]
      : await projectAdvisories(run, issues, dispositions, limit, warnings)
  return { errors, advisories, warnings }
}
