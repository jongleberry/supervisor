import { writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readChangedDiff, readPullDiff } from '../src/pulldiff/index.js'
import { cloneDir } from '../src/pulldiff/git.js'
import { gitCommand } from './helpers/git-diff.js'
import { AUTHOR, git, REPO, scratchRepo } from './helpers/scratch-repo.js'

let repo: Awaited<ReturnType<typeof scratchRepo>>
beforeEach(async () => {
  repo = await scratchRepo()
})
afterEach(async () => {
  await repo.remove()
})

const ran = (name: string) =>
  repo.calls.filter(({ command, args }) => command === 'git' && gitCommand(args)[0] === name)

describe("reading a pull request's diff with Git", () => {
  it('reads more files than the GitHub API returns, in the checkout', async () => {
    const { work, env, github, pullRequest } = repo
    const files = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`f${i}.ts`, 'x\n']))
    const head = await pullRequest(files)
    const request = { repository: REPO, pr: 7, env, repoDir: work, head }
    const read = await readPullDiff(github(head), request)
    expect(read.diff.match(/^diff --git /gm)).toHaveLength(301)
    expect(read).toMatchObject({ headSha: head, tree: work })
    expect(ran('init')).toEqual([])
  })

  it('leaves the branch and the files of the checkout as they were', async () => {
    const { work, env, github, pullRequest } = repo
    const head = await pullRequest({ 'a.ts': 'two\n' })
    await writeFile(join(work, 'a.ts'), 'unfinished\n')
    const request = { repository: REPO, pr: 7, env, repoDir: work }
    expect((await readPullDiff(github(head), request)).diff).toContain('-one\n+two\n')
    expect(await git(work, 'branch', '--show-current')).toBe('main')
    expect(await git(work, 'status', '--porcelain')).toBe('M a.ts')
  })

  it("shows a change that the checkout's attributes and settings would hide", async () => {
    const { work, env, github, pullRequest } = repo
    const head = await pullRequest({ 'a.ts': 'two\n' })
    await writeFile(join(work, '.gitattributes'), '*.ts -diff\n')
    await git(work, 'config', 'diff.noprefix', 'true')
    await git(work, 'config', 'diff.relative', 'true')
    await git(work, 'config', 'diff.context', '0')
    await git(work, 'config', 'core.bigFileThreshold', '1')
    const request = { repository: REPO, pr: 7, env, repoDir: work }
    const { diff } = await readPullDiff(github(head), request)
    expect(diff).toContain('diff --git a/a.ts b/a.ts\n')
    expect(diff).toContain('-one\n+two\n')
  })

  it('makes its own clone without a checkout, and fetches into it the next time', async () => {
    const { work, env, commit, github, pullRequest } = repo
    const head = await pullRequest({ 'a.ts': 'two\n' })
    const request = { repository: REPO, pr: 7, env }
    const tree = cloneDir(env, REPO)
    const first = await readPullDiff(github(head), request)
    expect(first).toMatchObject({ tree, headSha: head })
    expect(first.diff).toContain('-one\n+two\n')
    expect(await git(tree, 'rev-parse', '--is-bare-repository')).toBe('true')

    await git(work, 'switch', '--quiet', 'topic')
    const next = await commit({ 'a.ts': 'three\n' })
    await git(work, 'push', '--quiet', 'origin', 'topic')
    const second = await readPullDiff(github(next), request)
    expect(second.diff).toContain('-one\n+three\n')
    expect(await git(tree, 'cat-file', '-t', head)).toBe('commit')
  })

  it('uses its own clone when Git fails in the checkout', async () => {
    const { temp, env, github, pullRequest } = repo
    const head = await pullRequest({ 'a.ts': 'two\n' })
    const repoDir = join(temp, 'not-a-repository')
    const read = await readPullDiff(github(head), { repository: REPO, pr: 7, env, repoDir })
    expect(read.tree).toBe(cloneDir(env, REPO))
    expect(read.diff).toContain('-one\n+two\n')
  })

  it('fails with both reasons, and never asks GitHub for the diff', async () => {
    const { work, env, calls, github } = repo
    const missing = 'e'.repeat(40)
    const request = { repository: REPO, pr: 7, env, repoDir: work }
    const failure = await readPullDiff(github(missing), request).catch((err: Error) => err.message)
    expect(failure).toContain('supervisor reads diffs only from local Git')
    expect(failure).toContain('The checkout failed first: ')
    const asked = calls.filter(({ command }) => command === 'gh')
    expect(asked.every(({ args }) => args[0] === 'pr' && args[1] === 'view')).toBe(true)
  })

  it('refuses a head other than the one the caller read', async () => {
    const { work, env, github, pullRequest } = repo
    const head = await pullRequest({ 'a.ts': 'two\n' })
    const request = { repository: REPO, pr: 7, env, repoDir: work, head: 'f'.repeat(40) }
    await expect(readPullDiff(github(head), request)).rejects.toThrow(
      `${REPO}#7 got a new head while its diff was read`,
    )
  })

  it('refuses an empty diff where a check decides on it', async () => {
    const { work, env, github } = repo
    await git(work, 'switch', '--quiet', '-c', 'topic')
    await git(work, ...AUTHOR, 'commit', '--quiet', '--no-gpg-sign', '--allow-empty', '-m', 'none')
    await git(work, 'push', '--quiet', 'origin', 'topic')
    const head = await git(work, 'rev-parse', 'HEAD')
    const request = { repository: REPO, pr: 7, env, repoDir: work }
    expect((await readPullDiff(github(head), request)).diff).toBe('')
    await expect(readChangedDiff(github(head), request)).rejects.toThrow('Git found no diff')
  })
})

it('keeps clones in the cache directory', () => {
  expect(cloneDir({}, 'Example-Org/App')).toBe(
    join(homedir(), '.cache/supervisor/clones/example-org/app.git'),
  )
})
