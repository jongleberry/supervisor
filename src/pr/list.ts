import { isObject, type JsonObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { hasProvenanceMarker } from './comments.js'
import { extractProvenanceSection } from './provenance-section.js'
import { ghJson, PrToolError } from './gh-client.js'

const OPEN_PULLS_QUERY = [
  'query($owner: String!, $repo: String!, $cursor: String) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequests(states: [OPEN], first: 50, after: $cursor) {',
  '      pageInfo { hasNextPage endCursor }',
  '      nodes {',
  '        number title url isDraft body author { login }',
  '        comments(first: 100) { pageInfo { hasNextPage endCursor } nodes { body author { login } } }',
  '      }',
  '    }',
  '  }',
  '}',
].join('\n')

const PULL_COMMENTS_QUERY = [
  'query($owner: String!, $repo: String!, $number: Int!, $cursor: String!) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequest(number: $number) {',
  '      comments(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { body author { login } } }',
  '    }',
  '  }',
  '}',
].join('\n')

export interface ProvenancePull {
  repository: string
  number: number
  title: string
  url: string
  isDraft: boolean
}

function badResponse(message: string): never {
  throw new PrToolError('gh-invalid-response', `gh api graphql ${message}`)
}

function parseAuthorLogin(raw: unknown, label: string): string | null {
  if (raw === null) return null
  if (!isObject(raw) || typeof raw.login !== 'string' || raw.login === '') {
    badResponse(`returned unexpected ${label} author`)
  }
  return raw.login.toLowerCase()
}

export async function runGraphql(
  run: RunProcess,
  query: string,
  owner: string,
  repo: string,
  extra: string[],
): Promise<JsonObject> {
  const args = [
    'api',
    'graphql',
    '-f',
    `query=${query}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `repo=${repo}`,
    ...extra,
  ]
  const raw = await ghJson(run, args, 'api graphql')
  if (!isObject(raw)) badResponse('returned an unexpected response')
  if (Array.isArray(raw.errors) && raw.errors.length > 0) {
    const first = raw.errors[0]
    const msg =
      isObject(first) && typeof first.message === 'string' && first.message.trim() !== ''
        ? first.message
        : 'GraphQL request returned errors'
    throw new PrToolError('gh-failed', msg)
  }
  if (!isObject(raw.data)) badResponse('returned no data')
  return raw.data
}

export function parsePageInfo(
  raw: unknown,
  label: string,
  prev: string | undefined,
): string | undefined {
  if (!isObject(raw) || typeof raw.hasNextPage !== 'boolean') {
    badResponse(`returned unexpected ${label} pageInfo`)
  }
  if (!raw.hasNextPage) return undefined
  if (typeof raw.endCursor !== 'string' || raw.endCursor === '' || raw.endCursor === prev) {
    badResponse(`returned invalid ${label} endCursor`)
  }
  return raw.endCursor
}

function parseCommentsPage(
  raw: unknown,
  prAuthor: string,
  prev: string | undefined,
): { matched: boolean; nextCursor: string | undefined } {
  if (!isObject(raw) || !Array.isArray(raw.nodes)) badResponse('returned unexpected comments')
  let matched = false
  for (const node of raw.nodes) {
    if (!isObject(node) || typeof node.body !== 'string')
      badResponse('returned unexpected comment node')
    matched ||=
      parseAuthorLogin(node.author, 'comment') === prAuthor && hasProvenanceMarker(node.body)
  }
  if (matched) return { matched: true, nextCursor: undefined }
  return { matched: false, nextCursor: parsePageInfo(raw.pageInfo, 'comments', prev) }
}

async function hasProvenanceInRemainingComments(
  run: RunProcess,
  owner: string,
  repo: string,
  number: number,
  prAuthor: string,
  firstCursor: string,
): Promise<boolean> {
  let cursor: string | undefined = firstCursor
  while (cursor !== undefined) {
    const extra = ['-F', `number=${number}`, '-f', `cursor=${cursor}`]
    const data = await runGraphql(run, PULL_COMMENTS_QUERY, owner, repo, extra)
    const repoObj = isObject(data.repository) ? data.repository : undefined
    const pullObj = repoObj && isObject(repoObj.pullRequest) ? repoObj.pullRequest : undefined
    if (pullObj === undefined) {
      throw new PrToolError('not-found', `Pull request ${owner}/${repo}#${number} was not found.`)
    }
    const page = parseCommentsPage(pullObj.comments, prAuthor, cursor)
    if (page.matched) return true
    cursor = page.nextCursor
  }
  return false
}

/**
 * List open pull requests in `repository` whose description holds a supervisor provenance section,
 * or, for older ones, a provenance comment by the pull request's author.
 */
export async function listProvenancePulls(
  run: RunProcess,
  repository: string,
): Promise<ProvenancePull[]> {
  const [owner, repo] = repository.split('/') as [string, string]
  const pulls: ProvenancePull[] = []
  let cursor: string | undefined
  while (true) {
    const extra = cursor === undefined ? [] : ['-f', `cursor=${cursor}`]
    const data = await runGraphql(run, OPEN_PULLS_QUERY, owner, repo, extra)
    if (!isObject(data.repository)) {
      throw new PrToolError('not-found', `Repository ${repository} was not found.`)
    }
    const conn = data.repository.pullRequests
    if (!isObject(conn) || !Array.isArray(conn.nodes)) {
      badResponse('returned unexpected pullRequests payload')
    }
    for (const node of conn.nodes) {
      if (
        !isObject(node) ||
        typeof node.number !== 'number' ||
        typeof node.title !== 'string' ||
        typeof node.url !== 'string' ||
        typeof node.isDraft !== 'boolean' ||
        typeof node.body !== 'string'
      ) {
        badResponse('returned unexpected pull request node')
      }
      const prAuthor = parseAuthorLogin(node.author, 'pull request')
      if (prAuthor === null) continue
      const firstPage = parseCommentsPage(node.comments, prAuthor, undefined)
      let matched = firstPage.matched || extractProvenanceSection(node.body) !== undefined
      if (!matched && firstPage.nextCursor !== undefined) {
        matched = await hasProvenanceInRemainingComments(
          run,
          owner,
          repo,
          node.number,
          prAuthor,
          firstPage.nextCursor,
        )
      }
      if (matched) {
        pulls.push({
          repository,
          number: node.number,
          title: node.title,
          url: node.url,
          isDraft: node.isDraft,
        })
      }
    }
    cursor = parsePageInfo(conn.pageInfo, 'pullRequests', cursor)
    if (cursor === undefined) break
  }
  pulls.sort((a, b) => a.number - b.number)
  return pulls
}
