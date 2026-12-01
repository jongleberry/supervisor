import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { PrToolError } from './gh-client.js'
import { badResponse, parsePageInfo, runGraphql } from './graphql.js'
import { hasClaim } from './list-claims.js'

export { parsePageInfo, runGraphql } from './graphql.js'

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

export interface ProvenancePull {
  repository: string
  number: number
  title: string
  url: string
  isDraft: boolean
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
      if (await hasClaim(run, repository, node)) {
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
