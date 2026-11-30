import { isObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { PrToolError } from './gh-client.js'
import { runGraphql } from './list.js'

// Read apart from the pull requests: it needs the `read:project` scope, which `gh auth login`
// does not grant by default, and a refusal must not hide who owns what.
const PROJECTS_QUERY = [
  'query($owner: String!, $repo: String!, $cursor: String) {',
  '  repository(owner: $owner, name: $repo) {',
  '    pullRequests(states: [OPEN], first: 50, after: $cursor) {',
  '      nodes { number projectItems(first: 20) { nodes { project { id title } } } }',
  '    }',
  '  }',
  '}',
].join('\n')

/** The projects of each open pull request on the page that starts at `cursor`, by number. */
export async function readProjectPage(
  run: RunProcess,
  repository: string,
  cursor: string | undefined,
): Promise<Map<number, Array<{ id: string; title: string }>>> {
  const [owner, repo] = repository.split('/') as [string, string]
  const extra = cursor === undefined ? [] : ['-f', `cursor=${cursor}`]
  const data = await runGraphql(run, PROJECTS_QUERY, owner, repo, extra)
  const conn = isObject(data.repository) ? data.repository.pullRequests : undefined
  if (!isObject(conn) || !Array.isArray(conn.nodes)) {
    throw new PrToolError('gh-invalid-response', 'gh api graphql returned unexpected projects')
  }
  const byNumber = new Map<number, Array<{ id: string; title: string }>>()
  for (const node of conn.nodes) {
    const items =
      isObject(node) && isObject(node.projectItems) ? node.projectItems.nodes : undefined
    if (!isObject(node) || typeof node.number !== 'number' || !Array.isArray(items)) {
      throw new PrToolError('gh-invalid-response', 'gh api graphql returned unexpected projects')
    }
    byNumber.set(
      node.number,
      items.flatMap((item: unknown) =>
        isObject(item) && isObject(item.project)
          ? [{ id: item.project.id as string, title: item.project.title as string }]
          : [],
      ),
    )
  }
  return byNumber
}
