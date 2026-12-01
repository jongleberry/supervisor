import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { hasProvenanceMarker } from './comments.js'
import { PrToolError } from './gh-client.js'
import { parsePageInfo, runGraphql } from './list.js'
import { readProjectPage } from './ownership-projects.js'
import { bodyClaim, sectionField } from './provenance-section.js'

const OPEN_PULLS_QUERY = [
  'query($owner: String!, $repo: String!, $cursor: String) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequests(states: [OPEN], first: 50, after: $cursor) {',
  '      pageInfo { hasNextPage endCursor }',
  '      nodes {',
  '        id number title url isDraft body author { login }',
  '        milestone { number title }',
  '        comments(last: 100) { pageInfo { hasPreviousPage startCursor } nodes { body author { login } } }',
  '      }',
  '    }',
  '  }',
  '}',
].join('\n')

const OLDER_COMMENTS_QUERY = [
  'query($owner: String!, $repo: String!, $number: Int!, $before: String!) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequest(number: $number) {',
  '      comments(last: 100, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { body author { login } } }',
  '    }',
  '  }',
  '}',
].join('\n')

/** The session a provenance section (or an older provenance comment) names as holding the pull request. */
export interface PullOwner {
  session: string
  role: string
}

export interface OpenPull {
  repository: string
  number: number
  nodeId: string
  title: string
  url: string
  isDraft: boolean
  body: string
  milestone: { number: number; title: string } | null
  /** Null when the projects could not be read: project drift is then unknown. */
  projects: Array<{ id: string; title: string }> | null
  /** Null when the pull request has no usable provenance claim: nobody is known to own it. */
  owner: PullOwner | null
}

function bad(message: string): never {
  throw new PrToolError('gh-invalid-response', `gh api graphql returned ${message}`)
}

/**
 * The owner a pull request's own provenance comments name (the fallback for pull requests opened
 * before provenance moved into the description): the latest one by its author whose role is
 * author or shepherd and that names a session. Nothing is guessed when no comment qualifies.
 */
function ownerOf(comments: unknown[], prAuthor: string): PullOwner | null {
  for (const node of comments.toReversed()) {
    if (!isObject(node) || typeof node.body !== 'string') bad('an unexpected comment node')
    const login = isObject(node.author) ? node.author.login : undefined
    if (typeof login !== 'string' || login.toLowerCase() !== prAuthor) continue
    if (!hasProvenanceMarker(node.body)) continue
    const role = sectionField(node.body, 'role')
    const session = sectionField(node.body, 'session')
    if ((role === 'author' || role === 'shepherd') && session !== '') return { session, role }
  }
  return null
}

interface ParsedPull {
  pull: OpenPull
  /** The lowercase author login; undefined for a deleted account. */
  author: string | undefined
  /** Where older comments start when the newest 100 did not hold them all. */
  before: string | undefined
}

function parsePull(repository: string, node: unknown): ParsedPull {
  if (
    !isObject(node) ||
    typeof node.id !== 'string' ||
    typeof node.number !== 'number' ||
    typeof node.title !== 'string' ||
    typeof node.url !== 'string' ||
    typeof node.isDraft !== 'boolean' ||
    typeof node.body !== 'string' ||
    !isObject(node.comments) ||
    !Array.isArray(node.comments.nodes)
  ) {
    bad('an unexpected pull request node')
  }
  const author = isObject(node.author) ? node.author.login : undefined
  const milestone = isObject(node.milestone)
    ? { number: node.milestone.number as number, title: node.milestone.title as string }
    : null
  const info = node.comments.pageInfo
  const before = isObject(info) && info.hasPreviousPage === true ? info.startCursor : undefined
  const login = typeof author === 'string' ? author.toLowerCase() : undefined
  const owner =
    bodyClaim(node.body) ?? (login === undefined ? null : ownerOf(node.comments.nodes, login))
  const pull = {
    repository,
    number: node.number,
    nodeId: node.id,
    title: node.title,
    url: node.url,
    isDraft: node.isDraft,
    body: node.body,
    milestone,
    projects: null,
    owner,
  }
  return { pull, author: login, before: before as string | undefined }
}

/** Pages back through older comments of one pull request until an owner turns up. */
async function olderOwner(
  run: RunProcess,
  repository: string,
  number: number,
  author: string,
  start: string,
): Promise<PullOwner | null> {
  const [owner, repo] = repository.split('/') as [string, string]
  let before: string | undefined = start
  while (before !== undefined) {
    const extra = ['-F', `number=${number}`, '-f', `before=${before}`]
    const data = await runGraphql(run, OLDER_COMMENTS_QUERY, owner, repo, extra)
    const pr = isObject(data.repository) ? data.repository.pullRequest : undefined
    const comments = isObject(pr) ? pr.comments : undefined
    if (!isObject(comments) || !Array.isArray(comments.nodes)) bad('an unexpected comments payload')
    const found = ownerOf(comments.nodes, author)
    if (found !== null) return found
    const info = comments.pageInfo
    const next = isObject(info) && info.hasPreviousPage === true ? info.startCursor : undefined
    if (next !== undefined && (typeof next !== 'string' || next === before)) {
      bad('an invalid startCursor')
    }
    before = next as string | undefined
  }
  return null
}

export interface OpenPulls {
  pulls: OpenPull[]
  /** Why the projects could not be read (they need `read:project`); each pull's `projects` is then null. */
  projectsError: string | null
}

/**
 * Every open pull request of `repository` with its owner, milestone and projects, paginated.
 * Projects are read apart from the rest, so a token that lacks `read:project` costs only the
 * project drift check, never the ownership report.
 */
export async function listOpenPulls(run: RunProcess, repository: string): Promise<OpenPulls> {
  const [owner, repo] = repository.split('/') as [string, string]
  const pulls: OpenPull[] = []
  let projectsError: string | null = null
  let cursor: string | undefined
  do {
    const extra = cursor === undefined ? [] : ['-f', `cursor=${cursor}`]
    const data = await runGraphql(run, OPEN_PULLS_QUERY, owner, repo, extra)
    if (!isObject(data.repository)) {
      throw new PrToolError('not-found', `Repository ${repository} was not found.`)
    }
    const conn = data.repository.pullRequests
    if (!isObject(conn) || !Array.isArray(conn.nodes)) bad('an unexpected pullRequests payload')
    const page = conn.nodes.map((node) => parsePull(repository, node))
    let projects: Map<number, OpenPull['projects']> | null = null
    if (projectsError === null) {
      try {
        projects = await readProjectPage(run, repository, cursor)
      } catch (error) {
        projectsError = (error as Error).message
      }
    }
    for (const { pull, author, before } of page) {
      if (pull.owner === null && author !== undefined && before !== undefined) {
        pull.owner = await olderOwner(run, repository, pull.number, author, before)
      }
      pull.projects = projects === null ? null : (projects.get(pull.number) ?? null)
      pulls.push(pull)
    }
    cursor = parsePageInfo(conn.pageInfo, 'pullRequests', cursor)
  } while (cursor !== undefined)
  return { pulls: pulls.sort((a, b) => a.number - b.number), projectsError }
}
