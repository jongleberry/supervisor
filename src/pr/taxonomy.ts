import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { ghJson, PrToolError, runGh } from './gh-client.js'

const ISSUE_TAXONOMY_QUERY = `
query($owner: String!, $repo: String!, $issue: Int!) {
  repository(owner: $owner, name: $repo) {
    issue(number: $issue) {
      state
      milestone { number state title }
    }
  }
}`.trim()

// Read apart from the milestone: it needs the `read:project` scope, which `gh auth login` does
// not grant by default, and a refusal must not hide the milestone.
const ISSUE_PROJECTS_QUERY = `
query($owner: String!, $repo: String!, $issue: Int!) {
  repository(owner: $owner, name: $repo) {
    issue(number: $issue) {
      projectItems(first: 20) {
        nodes {
          project { id title closed url }
        }
      }
    }
  }
}`.trim()

const ADD_PROJECT_ITEM_MUTATION = `
mutation($projectId: ID!, $contentId: ID!) {
  addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
    item { id }
  }
}`.trim()

export interface IssueTaxonomy {
  milestone: { number: number; title: string } | null
  projects: Array<{ id: string; title: string }>
}

/**
 * What one issue belongs to, with the state of each milestone and project, so the taxonomy
 * copy and the completion audit judge a closed milestone or project the same way.
 */
export interface IssueContext {
  state: string | undefined
  milestone: { number: number; title: string; open: boolean } | null
  projects: Array<{ id: string; title: string; url: string; open: boolean }>
  /** Why the projects could not be read; `projects` is then empty and the milestone still holds. */
  projectsError?: Error
}

async function readIssueNode(
  run: RunProcess,
  query: string,
  repository: string,
  issue: number,
): Promise<Record<string, unknown> | undefined> {
  const [owner, repo] = repository.split('/') as [string, string]
  const raw = await ghJson(
    run,
    [
      'api',
      'graphql',
      '-f',
      `query=${query}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `repo=${repo}`,
      '-F',
      `issue=${issue}`,
    ],
    'api graphql',
  )
  const data = isObject(raw) && isObject(raw.data) ? raw.data : undefined
  const repoObj = data && isObject(data.repository) ? data.repository : undefined
  return repoObj && isObject(repoObj.issue) ? repoObj.issue : undefined
}

async function readProjects(
  run: RunProcess,
  repository: string,
  issue: number,
): Promise<IssueContext['projects']> {
  const issueObj = await readIssueNode(run, ISSUE_PROJECTS_QUERY, repository, issue)
  const projects: IssueContext['projects'] = []
  const seen = new Set<string>()
  const items = isObject(issueObj?.projectItems) ? issueObj.projectItems : undefined
  const nodes = items && Array.isArray(items.nodes) ? items.nodes : []
  for (const node of nodes) {
    if (!isObject(node) || !isObject(node.project)) continue
    const proj = node.project
    if (typeof proj.id === 'string' && typeof proj.title === 'string' && !seen.has(proj.id)) {
      seen.add(proj.id)
      projects.push({
        id: proj.id,
        title: proj.title,
        url: typeof proj.url === 'string' ? proj.url : '',
        open: proj.closed === false,
      })
    }
  }
  return projects
}

export async function readIssueContext(
  run: RunProcess,
  repository: string,
  issue: number,
): Promise<IssueContext> {
  const issueObj = await readIssueNode(run, ISSUE_TAXONOMY_QUERY, repository, issue)
  if (!issueObj) {
    throw new PrToolError('not-found', `Issue ${repository}#${issue} was not found.`)
  }
  let milestone: IssueContext['milestone'] = null
  if (
    isObject(issueObj.milestone) &&
    typeof issueObj.milestone.number === 'number' &&
    typeof issueObj.milestone.title === 'string'
  ) {
    milestone = {
      number: issueObj.milestone.number,
      title: issueObj.milestone.title,
      open: issueObj.milestone.state === 'OPEN',
    }
  }
  const state = typeof issueObj.state === 'string' ? issueObj.state : undefined
  try {
    return { state, milestone, projects: await readProjects(run, repository, issue) }
  } catch (error) {
    return { state, milestone, projects: [], projectsError: error as Error }
  }
}

/** The open milestone and open projects of an issue: what a PR inherits. */
export async function readIssueTaxonomy(
  run: RunProcess,
  repository: string,
  issue: number,
): Promise<IssueTaxonomy & { warnings: string[] }> {
  const context = await readIssueContext(run, repository, issue)
  return {
    warnings: context.projectsError
      ? [
          `Could not read projects for ${repository}#${issue}. Skipped copying projects: ${context.projectsError.message}`,
        ]
      : [],
    milestone: context.milestone?.open
      ? { number: context.milestone.number, title: context.milestone.title }
      : null,
    projects: context.projects.filter((p) => p.open).map((p) => ({ id: p.id, title: p.title })),
  }
}

export async function applyIssueTaxonomy(
  run: RunProcess,
  repository: string,
  pr: number,
  prNodeId: string,
  taxonomy: IssueTaxonomy,
): Promise<void> {
  if (taxonomy.milestone !== null) {
    await runGh(
      run,
      [
        'api',
        '-X',
        'PATCH',
        `repos/${repository}/issues/${pr}`,
        '-F',
        `milestone=${taxonomy.milestone.number}`,
        '--jq',
        '{milestone: (.milestone.number // null)}',
      ],
      `api repos/${repository}/issues/${pr}`,
    )
  }
  for (const project of taxonomy.projects) {
    await runGh(
      run,
      [
        'api',
        'graphql',
        '-f',
        `query=${ADD_PROJECT_ITEM_MUTATION}`,
        '-f',
        `projectId=${project.id}`,
        '-f',
        `contentId=${prNodeId}`,
      ],
      'api graphql',
    )
  }
}
