import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProcessResult, RunProcess } from '../../src/state/process.js'
import { createFakeGh, getFieldArg, okJson } from './pr.js'
import { REPO } from './pr-list.js'

export const MARKER = '<!-- supervisor:provenance v1 -->'
export const provenance = (session: string, role = 'author') =>
  `${MARKER}\n- harness: claude-code\n- version: 1\n- models: m\n- session: ${session}\n- role: ${role}`

export interface PullInput {
  number: number
  title?: string
  body?: string
  author?: string | null
  comments?: Array<{ body: string; author?: string | null }>
  milestone?: { number: number; title: string } | null
  projects?: unknown[]
}

export function pullNode(input: PullInput) {
  const author = input.author === undefined ? 'jonathanong' : input.author
  return {
    id: `node-${input.number}`,
    number: input.number,
    title: input.title ?? `PR ${input.number}`,
    url: `https://github.com/${REPO}/pull/${input.number}`,
    isDraft: false,
    body: input.body ?? '',
    author: author === null ? null : { login: author },
    milestone: input.milestone ?? null,
    projectItems: { nodes: input.projects ?? [] },
    comments: {
      nodes: (input.comments ?? []).map((c) => ({
        body: c.body,
        author: c.author === null ? null : { login: c.author ?? author },
      })),
    },
  }
}

export const project = (id: string, title: string) => ({ project: { id, title } })

export interface IssueInput {
  state?: string
  milestone?: { number: number; state: string; title: string } | null
  projects?: Array<{ id: string; title: string; closed: boolean }>
}

export function pageOf(nodes: unknown[], next?: string) {
  return okJson({
    data: {
      repository: {
        pullRequests: {
          pageInfo: { hasNextPage: next !== undefined, endCursor: next ?? null },
          nodes,
        },
      },
    },
  })
}

/** The page of nodes `pages` holds, as the separate projects query answers it. */
function projectsOf(page: ProcessResult): ProcessResult {
  const parsed = JSON.parse(page.stdout) as {
    data?: { repository?: { pullRequests?: { nodes?: Array<Record<string, unknown>> } } }
  }
  const nodes = (parsed.data?.repository?.pullRequests?.nodes ?? []).map((n) => ({
    number: n.number,
    projectItems: n.projectItems,
  }))
  return okJson({ data: { repository: { pullRequests: { nodes } } } })
}

export function world(
  pages: ProcessResult[],
  issues: Record<string, IssueInput | undefined>,
  projects?: ProcessResult,
) {
  return createFakeGh((args) => {
    const query = getFieldArg(args, 'query') ?? ''
    if (query.includes('pullRequests(')) {
      const page = pages[getFieldArg(args, 'cursor') === undefined ? 0 : 1]!
      if (!query.includes('projectItems')) return page
      return projects ?? projectsOf(page)
    }
    if (query.includes('addProjectV2ItemById')) return okJson({ data: {} })
    if (args.includes('PATCH')) return okJson({ milestone: 1 })
    const issue = issues[`${getFieldArg(args, 'repo')}#${getFieldArg(args, 'issue')}`]
    if (issue === undefined) return { code: 1, stdout: '', stderr: 'boom' }
    const node = query.includes('projectItems')
      ? { projectItems: { nodes: (issue.projects ?? []).map((p) => ({ project: p })) } }
      : { state: issue.state ?? 'OPEN', milestone: issue.milestone ?? null }
    return okJson({ data: { repository: { issue: node } } })
  })
}

export async function sessionsFile(content: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ownership-'))
  const path = join(dir, 'sessions.json')
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
  return path
}

export const unexpected: RunProcess = async () => {
  throw new Error('unexpected process')
}

export const MILESTONE = { number: 3, state: 'OPEN', title: 'v1' }
export const ISSUES = {
  'example-repo#10': {
    milestone: MILESTONE,
    projects: [
      { id: 'P1', title: 'Roadmap', closed: false },
      { id: 'P2', title: 'Old', closed: true },
    ],
  },
  'example-repo#11': { milestone: { number: 3, state: 'OPEN', title: 'v1' } },
  'example-repo#12': { milestone: { number: 9, state: 'CLOSED', title: 'old' } },
  'example-repo#13': { projects: [{ id: 'P1', title: 'Roadmap', closed: false }] },
  'other#4': { milestone: { number: 1, state: 'OPEN', title: 'x' }, projects: [] },
}

export const PULLS = [
  pullNode({ number: 3, comments: [{ body: 'plain' }] }),
  pullNode({
    number: 2,
    title: 'two\nlines',
    body: 'Closes #10',
    comments: [
      { body: provenance('old-session', 'author') },
      { body: provenance('gone-session', 'shepherd') },
      { body: provenance('reviewer-session', 'reviewer') },
    ],
  }),
  pullNode({
    number: 1,
    body: 'Fixes #12\nCloses #404',
    comments: [
      { body: provenance('live-1') },
      { body: provenance('intruder'), author: 'someone-else' },
      { body: provenance('ignored'), author: null },
      { body: `${MARKER}\n- session:\n- role: author` },
      { body: MARKER },
    ],
  }),
  pullNode({
    number: 4,
    body: 'Closes #11 and closes example-org/other#4 and closes #13',
    author: null,
    milestone: { number: 5, title: 'Other' },
    projects: [project('P1', 'Roadmap'), {}],
  }),
]
