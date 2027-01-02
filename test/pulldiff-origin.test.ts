import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readPullDiff } from '../src/pulldiff/index.js'
import { cloneDir } from '../src/pulldiff/git.js'
import { git, REPO, scratchRepo } from './helpers/scratch-repo.js'

let repo: Awaited<ReturnType<typeof scratchRepo>>
beforeEach(async () => {
  repo = await scratchRepo()
})
afterEach(async () => {
  await repo.remove()
})

describe('the origin of a checkout', () => {
  it.each([
    'git@github.com:Example-Org/App.git',
    'ssh://git@github.com/example-org/app',
    'https://user@github.com/example-org/app/',
  ])('reads in a checkout whose origin is %s', async (url) => {
    const { work, env, github, pullRequest } = repo
    const head = await pullRequest({ 'a.ts': 'two\n' })
    const read = await readPullDiff(github(head, url), {
      repository: REPO,
      pr: 7,
      env,
      repoDir: work,
    })
    expect(read.tree).toBe(work)
  })

  it.each([
    'https://github.com/example-user/app.git',
    'https://example.test/example-org/app.git',
    'example-org/app',
  ])('reads in its own clone when the origin of the checkout is %s', async (url) => {
    const { temp, origin, work, env, commit, github, pullRequest } = repo
    const first = await pullRequest({ 'b.ts': 'first\n' })
    await git(work, 'switch', '--quiet', 'topic')
    const head = await commit({ 'c.ts': 'second\n' })
    await git(work, 'push', '--quiet', 'origin', 'topic')
    // The fork's main already holds the first commit, so its diff would leave that commit out.
    const fork = join(temp, 'fork.git')
    await git(temp, 'clone', '--quiet', '--bare', origin, fork)
    await git(fork, 'update-ref', 'refs/heads/main', first)
    await git(work, 'remote', 'set-url', 'origin', fork)
    const read = await readPullDiff(github(head, url), {
      repository: REPO,
      pr: 7,
      env,
      repoDir: work,
    })
    expect(read.tree).toBe(cloneDir(env, REPO))
    expect(read.diff).toContain('+first\n')
    expect(read.diff).toContain('+second\n')
  })
})
