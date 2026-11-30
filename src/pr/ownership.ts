import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { hasProvenanceMarker } from './comments.js'
import { ghJson, PrToolError } from './gh-client.js'

const OPEN_PULLS_QUERY = [
  'query($owner: String!, $repo: String!, $cursor: String) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequests(states: [OPEN], first: 50, after: $cursor) {',
  '      pageInfo { hasNextPage endCursor }',
  '      nodes {',
  '        id number title url isDraft body author { login }',
  '        milestone { number title }',
  '        projectItems(first: 20) { nodes { project { id title } } }',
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

/** The session a provenance comment names as holding the pull request. */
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
  projects: Array<{ id: string; title: string }>
  /** Null when the pull request has no usable provenance comment: nobody is known to own it. */
  owner: PullOwner | null
}

function bad(message: string): never {
  throw new PrToolError('gh-invalid-response', `gh api graphql returned ${message}`)
}

const field = (body: string, name: string): string =>
  new RegExp(`^- ${name}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(body)?.[1] ?? ''

/**
 * The owner a pull request's own provenance comments name: the latest one by its author whose
 * role is author or shepherd and that names a session. A reviewer's comment never claims the
 * pull request, and nothing is guessed when no comment qualifies.
 */
function ownerOf(comments: unknown[], prAuthor: string): PullOwner | null {
  for (const node of comments.toReversed()) {
    if (!isObject(node) || typeof node.body !== 'string') bad('an unexpected comment node')
    const login = isObject(node.author) ? node.author.login : undefined
    if (typeof login !== 'string' || login.toLowerCase() !== prAuthor) continue
    if (!hasProvenanceMarker(node.body)) continue
    const role = field(node.body, 'role')
    const session = field(node.body, 'session')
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
    !Array.isArray(node.comments.nodes) ||
    !isObject(node.projectItems) ||
    !Array.isArray(node.projectItems.nodes)
  ) {
    bad('an unexpected pull request node')
  }
  const author = isObject(node.author) ? node.author.login : undefined
  const milestone = isObject(node.milestone)
    ? { number: node.milestone.number as number, title: node.milestone.title as string }
    : null
  const projects = node.projectItems.nodes.flatMap((item: unknown) =>
    isObject(item) && isObject(item.project)
      ? [{ id: item.project.id as string, title: item.project.title as string }]
      : [],
  )
  const info = node.comments.pageInfo
  const before = isObject(info) && info.hasPreviousPage === true ? info.startCursor : undefined
  const login = typeof author === 'string' ? author.toLowerCase() : undefined
  const owner = login === undefined ? null : ownerOf(node.comments.nodes, login)
  const pull = {
    repository,
    number: node.number,
    nodeId: node.id,
    title: node.title,
    url: node.url,
    isDraft: node.isDraft,
    body: node.body,
    milestone,
    projects,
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
    const args = ['api', 'graphql', '-f', `query=${OLDER_COMMENTS_QUERY}`, '-f', `owner=${owner}`]
    args.push('-f', `repo=${repo}`, '-F', `number=${number}`, '-f', `before=${before}`)
    const raw = await ghJson(run, args, 'api graphql')
    const data = isObject(raw) && isObject(raw.data) ? raw.data : undefined
    const repoObj = data && isObject(data.repository) ? data.repository : undefined
    const pr = repoObj && isObject(repoObj.pullRequest) ? repoObj.pullRequest : undefined
    const comments = pr && isObject(pr.comments) ? pr.comments : undefined
    if (!comments || !Array.isArray(comments.nodes)) bad('an unexpected comments payload')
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

/** Every open pull request of `repository` with its owner, milestone and projects, paginated. */
export async function listOpenPulls(run: RunProcess, repository: string): Promise<OpenPull[]> {
  const [owner, repo] = repository.split('/') as [string, string]
  const pulls: OpenPull[] = []
  let cursor: string | undefined
  do {
    const args = ['api', 'graphql', '-f', `query=${OPEN_PULLS_QUERY}`, '-f', `owner=${owner}`]
    args.push('-f', `repo=${repo}`, ...(cursor === undefined ? [] : ['-f', `cursor=${cursor}`]))
    const raw = await ghJson(run, args, 'api graphql')
    const data = isObject(raw) && isObject(raw.data) ? raw.data : undefined
    const repoObj = data && isObject(data.repository) ? data.repository : undefined
    const conn = repoObj && isObject(repoObj.pullRequests) ? repoObj.pullRequests : undefined
    if (!conn || !Array.isArray(conn.nodes) || !isObject(conn.pageInfo)) {
      bad('an unexpected pullRequests payload')
    }
    for (const node of conn.nodes) {
      const { pull, author, before } = parsePull(repository, node)
      if (pull.owner === null && author !== undefined && before !== undefined) {
        pull.owner = await olderOwner(run, repository, pull.number, author, before)
      }
      pulls.push(pull)
    }
    const next = conn.pageInfo.hasNextPage === true ? conn.pageInfo.endCursor : undefined
    if (next !== undefined && (typeof next !== 'string' || next === cursor)) {
      bad('an invalid endCursor')
    }
    cursor = next as string | undefined
  } while (cursor !== undefined)
  return pulls.sort((a, b) => a.number - b.number)
}
