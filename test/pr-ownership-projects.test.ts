import { describe, expect, it } from 'vitest'
import type { ProcessResult } from '../src/state/process.js'
import { okJson } from './helpers/pr.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
import {
  ISSUES,
  pageOf,
  provenance,
  pullNode,
  sessionsFile,
  world,
} from './helpers/pr-ownership.js'

const refused: ProcessResult = {
  code: 1,
  stdout: '',
  stderr: "HTTP 403: your token has not been granted the required scopes: 'read:project'",
}
const projectsBody = (nodes: unknown) =>
  okJson({ data: { repository: { pullRequests: { nodes } } } })

describe('supervisor pr ownership without read:project', () => {
  it('keeps the ownership and milestone report and says project drift is unknown', async () => {
    const pulls = [
      pullNode({ number: 1 }),
      pullNode({
        number: 2,
        body: 'Closes #10',
        comments: [{ body: provenance('live-1') }],
      }),
    ]
    const gh = world([pageOf(pulls)], ISSUES, refused)
    const file = await sessionsFile([{ id: 'live-1', harness: 'claude' }])
    const args = ['pr', 'ownership', REPO, '--sessions', file]
    const res = await runPrCli(args, gh.run)
    expect(res.code).toBe(0)
    expect(res.stdout).toBe(
      [
        '#1  PR 1',
        '  unowned: no usable provenance',
        '#2  PR 2',
        '  drift: milestone of example-org/example-repo#10 is "v1"; the PR has none',
        "warning: project drift is unknown, the projects could not be read: gh api graphql exited 1: HTTP 403: your token has not been granted the required scopes: 'read:project'",
        '',
      ].join('\n'),
    )
    // Nothing is written to projects that could not be read.
    const applied = await runPrCli([...args, '--apply-taxonomy', '--pr', '2'], gh.run)
    expect(applied.stdout).toContain('applied: milestone v1, projects none')
    expect(gh.calls.some((c) => c.args.join(' ').includes('addProjectV2ItemById'))).toBe(false)
  })

  it('treats a malformed project page as unreadable projects', async () => {
    const bodies = [
      projectsBody(1),
      okJson({ data: { repository: null } }),
      projectsBody([null]),
      projectsBody([{ number: 'x', projectItems: { nodes: [] } }]),
      projectsBody([{ number: 1, projectItems: null }]),
    ]
    for (const body of bodies) {
      const gh = world([pageOf([pullNode({ number: 1 })])], ISSUES, body)
      const file = await sessionsFile([{ id: 'a', harness: 'claude' }])
      const res = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
      expect(res.code).toBe(0)
      expect(res.stdout).toContain('warning: project drift is unknown')
    }
  })

  it('reports project drift as unknown for a pull request missing from the project page', async () => {
    const gh = world([pageOf([pullNode({ number: 1 })])], ISSUES, projectsBody([]))
    const file = await sessionsFile([{ id: 'a', harness: 'claude' }])
    const res = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
    expect(res.stdout).toBe(
      '#1  PR 1\n  unowned: no usable provenance\n' +
        'warning: project drift is unknown for #1, it was not on the projects page\n',
    )
  })

  it('reads the projects of each page', async () => {
    const gh = world(
      [pageOf([pullNode({ number: 1 })], 'c1'), pageOf([pullNode({ number: 2 })])],
      ISSUES,
    )
    const file = await sessionsFile([{ id: 'a', harness: 'claude' }])
    await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
    const projectReads = gh.calls.filter((c) => c.args.join(' ').includes('projectItems'))
    expect(projectReads).toHaveLength(2)
  })
})
