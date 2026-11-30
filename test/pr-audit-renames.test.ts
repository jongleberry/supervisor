import { describe, expect, it } from 'vitest'
import { adviseSupersession, auditPr } from '../src/pr/pr-audit.js'
import { createFakeGh, getFieldArg, okJson } from './helpers/pr.js'
import { milestoneIssue, ok, REPO, world } from './helpers/pr-audit.js'

const RENAME = [
  'diff --git a/old/package.json b/new/package.json',
  'rename from old/package.json',
  'rename to new/package.json',
  '',
].join('\n')
const search = okJson([{ number: 60, title: 'Fix legacy-task', url: 'u' }])

describe('a renamed package.json', () => {
  it('reads the old path at the merge base and the new path at the head through the API', async () => {
    const gh = world({ diff: ok(RENAME), search })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.warnings).toEqual([])
    const reads = gh.calls.flatMap((c) => c.args.filter((a) => a.includes('/contents/')))
    expect(reads).toEqual([
      `repos/${REPO}/contents/old/package.json?ref=m1`,
      `repos/${REPO}/contents/new/package.json?ref=h1`,
    ])
    expect(gh.calls.find((c) => c.args[0] === 'issue')!.args.join(' ')).toContain('legacy-task')
  })

  it('reads the old path at the merge base and the new path at the head locally', async () => {
    const shows: string[] = []
    const run = createFakeGh((args) => {
      if (args[0] === 'diff') return ok(RENAME)
      if (args[0] === 'merge-base') return ok('abc123\n')
      if (args[0] === 'show') {
        shows.push(args[1]!)
        return args[1] === 'abc123:old/package.json'
          ? ok('{"scripts":{"legacy-task":"1","keep":"2"}}')
          : ok('{"scripts":{"keep":"2"}}')
      }
      return search
    }).run
    const lines = await adviseSupersession(run, REPO, 'main', 'topic', '/work')
    expect(shows).toEqual(['abc123:old/package.json', 'topic:new/package.json'])
    expect(lines).toContain('  #60: Fix legacy-task')
  })
})

describe('a package.json renamed to a name that is not a manifest', () => {
  const BACKUP = [
    'diff --git a/package.json b/package.json.bak',
    'rename from package.json',
    'rename to package.json.bak',
    '',
  ].join('\n')

  it('reads the old manifest as removed, as a deletion does', async () => {
    const gh = world({ diff: ok(BACKUP), search })
    await auditPr(gh.run, REPO, 7, '')
    const reads = gh.calls.flatMap((c) => c.args.filter((a) => a.includes('/contents/')))
    expect(reads).toEqual([
      `repos/${REPO}/contents/package.json?ref=m1`,
      `repos/${REPO}/contents/package.json?ref=h1`,
    ])
  })
})

describe('an unreadable diff block', () => {
  const BAD = 'diff --git garbled\ndeleted file mode 100644\n'

  it('is reported as a warning by the audit and the create-time advice', async () => {
    const audit = await auditPr(world({ diff: ok(BAD) }).run, REPO, 7, '')
    expect(audit.warnings).toEqual([expect.stringContaining('paths could not be read')])
    const run = createFakeGh((args) => (args[0] === 'diff' ? ok(BAD) : okJson([]))).run
    expect(await adviseSupersession(run, REPO, 'main', 'topic', '/work')).toEqual([
      expect.stringMatching(/^warning: .*paths could not be read/),
    ])
  })
})

describe('a project page that is full', () => {
  const P = { id: 'P1', title: 'Board', closed: false, url: 'https://example.test/board' }
  const node = (number: number) => ({
    content: {
      __typename: 'Issue',
      number,
      title: `Item ${number}`,
      state: 'OPEN',
      repository: { nameWithOwner: REPO },
    },
  })
  const issues = { '10': milestoneIssue('OPEN', null, [P]) }

  it('advises only when the whole project was read', async () => {
    const audit = (hasNextPage: boolean) =>
      auditPr(
        world({
          diff: ok(''),
          issues,
          project: okJson({
            data: { node: { items: { pageInfo: { hasNextPage }, nodes: [node(11)] } } },
          }),
        }).run,
        REPO,
        7,
        'Closes #10',
      )
    expect((await audit(false)).advisories).toHaveLength(1)
    expect((await audit(true)).advisories).toEqual([])
  })

  it('asks for the page info', async () => {
    const gh = world({ diff: ok(''), issues })
    await auditPr(gh.run, REPO, 7, 'Closes #10')
    const queries = gh.calls
      .map((c) => getFieldArg(c.args, 'query'))
      .filter((q) => q?.includes('ProjectV2'))
    expect(queries[0]).toContain('hasNextPage')
  })
})
