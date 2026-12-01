import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { hasProvenanceMarker } from './comments.js'
import { PrToolError } from './gh-client.js'
import { badResponse, parseAuthorLogin, parsePageInfo, runGraphql } from './graphql.js'
import { extractProvenanceSection } from './provenance-section.js'

const PULL_COMMENTS_QUERY = [
  'query($owner: String!, $repo: String!, $number: Int!, $cursor: String!) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequest(number: $number) {',
  '      comments(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { body author { login } } }',
  '    }',
  '  }',
  '}',
].join('\n')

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

/** The description's section counts for any pull request; the older comment needs the author. */
export async function hasClaim(run: RunProcess, repo: string, node: Record<string, unknown>) {
  const [owner, name] = repo.split('/') as [string, string]
  const { number, body, author, comments } = node as {
    number: number
    body: string
    author: unknown
    comments: unknown
  }
  if (extractProvenanceSection(body) !== undefined) return true
  const prAuthor = parseAuthorLogin(author, 'pull request')
  if (prAuthor === null) return false
  const first = parseCommentsPage(comments, prAuthor, undefined)
  if (first.matched || first.nextCursor === undefined) return first.matched
  const next = first.nextCursor
  return await hasProvenanceInRemainingComments(run, owner, name, number, prAuthor, next)
}

/**
 * List open pull requests in `repository` whose description holds a supervisor provenance section,
 * or, for older ones, a provenance comment by the pull request's author.
 */
