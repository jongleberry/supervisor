import { describe, expect, it } from 'vitest'
import { okJson } from './helpers/pr.js'
import { REPO, runPrCli } from './helpers/pr-list.js'
import {
  ISSUES,
  PULLS,
  pageOf,
  project,
  provenance,
  pullNode,
  sessionsFile,
  world,
} from './helpers/pr-ownership.js'

describe('supervisor pr ownership', () => {
  it('reports stale, unowned and drifting pull requests and writes nothing', async () => {
    const gh = world([pageOf(PULLS)], ISSUES)
    const file = await sessionsFile([
      { id: 'live-1', harness: 'claude' },
      { id: 'other-live', harness: 'codex' },
    ])
    const res = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
    expect(res.code).toBe(0)
    expect(res.stdout).toBe(
      [
        '#2  two lines',
        '  stale: shepherd session gone-session is not live',
        '  drift: milestone of example-org/example-repo#10 is "v1"; the PR has none',
        '  drift: project of example-org/example-repo#10 is "Roadmap"; the PR has none',
        '#3  PR 3',
        '  unowned: no usable provenance',
        '#4  PR 4',
        '  unowned: no usable provenance',
        '  drift: milestone of example-org/example-repo#11 is "v1"; the PR has Other',
        'warning: Closing issue example-org/example-repo#404 could not be read: gh api graphql exited 1: boom',
        '',
      ].join('\n'),
    )
    expect(gh.calls.some((c) => c.args.includes('PATCH'))).toBe(false)
    expect(gh.calls.some((c) => c.args.join(' ').includes('addProjectV2ItemById'))).toBe(false)
  })

  it('prints a live owner with drift and says so when nothing is found', async () => {
    const drifting = pullNode({
      number: 5,
      body: 'Closes #10 and closes #11',
      comments: [{ body: provenance('live-1') }],
      milestone: { number: 3, title: 'v1' },
    })
    const gh = world([pageOf([drifting])], ISSUES)
    const file = await sessionsFile({ sessions: [{ id: 'live-1', harness: 'claude' }] })
    const res = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], gh.run)
    expect(res.stdout).toBe(
      '#5  PR 5\n  drift: project of example-org/example-repo#10 is "Roadmap"; the PR has none\n',
    )
    const clean = world(
      [pageOf([pullNode({ number: 8, comments: [{ body: provenance('live-1') }] })])],
      ISSUES,
    )
    const none = await runPrCli(['pr', 'ownership', REPO, '--sessions', file], clean.run)
    expect(none.stdout).toContain('No findings.')
  })

  it('writes only what is missing with --apply-taxonomy and prints JSON on request', async () => {
    const both = pullNode({
      number: 6,
      body: 'Closes #10 and closes #11',
      comments: [{ body: provenance('live-1') }],
    })
    const projectOnly = pullNode({
      number: 5,
      body: 'Closes #10',
      comments: [{ body: provenance('live-1') }],
      milestone: { number: 3, title: 'v1' },
    })
    const milestoneOnly = pullNode({
      number: 9,
      body: 'Closes #11',
      comments: [{ body: provenance('live-1') }],
    })
    const unnamed = pullNode({
      number: 10,
      body: 'Closes #11',
      comments: [{ body: provenance('live-1') }],
    })
    const gh = world([pageOf([projectOnly, both, PULLS[3]!, milestoneOnly, unnamed])], ISSUES)
    const file = await sessionsFile([{ id: 'live-1', harness: 'claude' }])
    const base = ['pr', 'ownership', REPO, '--sessions', file]
    const args = [...base, '--apply-taxonomy', '--pr', '5', '--pr', '6', '--pr', '9']
    const text = await runPrCli(args, gh.run)
    expect(text.stdout).toContain('  applied: milestone none, projects Roadmap\n')
    expect(text.stdout).toContain('  applied: milestone v1, projects Roadmap\n')
    expect(text.stdout).toContain('  applied: milestone v1, projects none\n')
    expect(text.stdout).toContain('#10  PR 10\n  drift: milestone')
    expect(text.stdout).not.toContain(
      '#4  PR 4\n  unowned: no usable provenance\n  drift: milestone of example-org/example-repo#11 is "v1"; the PR has Other\n  applied',
    )
    const patches = gh.calls.filter((c) => c.args.includes('PATCH'))
    expect(patches.map((c) => c.args[3])).toEqual([
      'repos/example-org/example-repo/issues/6',
      'repos/example-org/example-repo/issues/9',
    ])
    expect(patches[0]!.args).toContain('milestone=3')
    const mutations = gh.calls.filter((c) => c.args.join(' ').includes('addProjectV2ItemById'))
    expect(mutations).toHaveLength(2)

    const json = await runPrCli([...base, '--json'], world([pageOf([both])], ISSUES).run)
    const parsed = JSON.parse(json.stdout) as {
      pulls: Array<{ number: number; ownership: string }>
    }
    expect(parsed.pulls).toMatchObject([{ number: 6, ownership: 'live', applied: null }])
  })

  it('skips an unusable project item and a pull request without a closing issue', async () => {
    const gh = world(
      [pageOf([pullNode({ number: 7, projects: [{}, project('P9', 'x')] })])],
      ISSUES,
    )
    const res = await runPrCli(
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([{ id: 'a', harness: 'claude' }])],
      gh.run,
    )
    expect(res.stdout).toBe('#7  PR 7\n  unowned: no usable provenance\n')
  })

  it('reads every page of pull requests', async () => {
    const gh = world([pageOf([PULLS[2]!], 'c1'), pageOf([PULLS[0]!])], ISSUES)
    const res = await runPrCli(
      [
        'pr',
        'ownership',
        REPO,
        '--sessions',
        await sessionsFile([{ id: 'live-1', harness: 'claude' }]),
      ],
      gh.run,
    )
    expect(res.stdout).toContain('#3  PR 3')
    expect(res.stdout).toContain('warning: Closing issue')
    const stuck = world([pageOf([], 'c1'), pageOf([], 'c1')], ISSUES)
    const bad = await runPrCli(
      ['pr', 'ownership', REPO, '--sessions', await sessionsFile([{ id: 'a', harness: 'claude' }])],
      stuck.run,
    )
    expect(bad.code).toBe(1)
    expect(bad.stderr).toContain('endCursor')
  })

  it('exits 1 on a failing or malformed GitHub read', async () => {
    const file = await sessionsFile([{ id: 'a', harness: 'claude' }])
    const bodies = [
      okJson({}),
      okJson({ data: {} }),
      okJson({ data: { repository: { pullRequests: null } } }),
      pageOf([{ number: 'x' }]),
      pageOf([{ ...pullNode({ number: 1 }), comments: { nodes: [null] } }]),
      okJson({
        data: {
          repository: {
            pullRequests: { nodes: [], pageInfo: { hasNextPage: true, endCursor: 7 } },
          },
        },
      }),
      { code: 1, stdout: '', stderr: 'HTTP 403' },
    ]
    for (const body of bodies) {
      const res = await runPrCli(
        ['pr', 'ownership', REPO, '--sessions', file],
        world([body], {}).run,
      )
      expect(res.code).toBe(1)
      expect(res.stderr).toContain('supervisor pr ownership:')
    }
  })
})
