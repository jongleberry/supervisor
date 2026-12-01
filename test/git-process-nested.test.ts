import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultGitProcessCheck } from '../src/cli/git-process.js'
import { done } from './helpers/loop.js'

const roots: string[] = []

async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'supervisor-nested-')))
  roots.push(root)
  const repo = join(root, 'repo')
  const worktree = join(repo, '.claude', 'worktrees', 'x')
  await mkdir(join(repo, '.git'), { recursive: true })
  await mkdir(join(worktree, 'src'), { recursive: true })
  await mkdir(join(repo, 'sub'))
  await writeFile(join(worktree, '.git'), 'gitdir: /repo/.git/worktrees/x\n')
  const lock = join(repo, '.git', 'index.lock')
  await writeFile(lock, '')
  const proc = join(root, 'proc')
  await mkdir(proc)
  let next = 1
  const git = async (cwd: string) => {
    const pid = String(next++)
    await mkdir(join(proc, pid))
    await writeFile(join(proc, pid, 'comm'), 'git\n')
    await symlink(cwd, join(proc, pid, 'cwd'))
    return pid
  }
  const check = defaultGitProcessCheck(async () => done('', 1), proc)
  return { root, repo, worktree, lock, proc, git, check }
}

describe('git process in a nested worktree', () => {
  afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
  })

  it('does not block a lock, at the worktree root or below it', async () => {
    const { repo, worktree, lock, git, check } = await setup()
    await git(worktree)
    await git(join(worktree, 'src'))
    expect(await check(repo, lock)).toBe(false)
  })

  it('still blocks from the checkout root and a plain subdirectory', async () => {
    const { repo, lock, git, check } = await setup()
    await git(join(repo, 'sub'))
    expect(await check(repo, lock)).toBe(true)
    const other = await setup()
    await other.git(other.repo)
    expect(await other.check(other.repo, other.lock)).toBe(true)
  })

  it('still blocks when the nested worktree process holds the lock open', async () => {
    const { repo, worktree, lock, proc, git, check } = await setup()
    const pid = await git(worktree)
    await mkdir(join(proc, pid, 'fd'))
    await symlink(lock, join(proc, pid, 'fd', '3'))
    expect(await check(repo, lock)).toBe(true)
  })

  it('counts the process when worktree detection fails', async () => {
    const { repo, worktree, lock, git, check } = await setup()
    await git(join(worktree, 'src'))
    await chmod(worktree, 0o000) // lstat of its .git fails with EACCES, not ENOENT
    try {
      expect(await check(repo, lock)).toBe(true)
    } finally {
      await chmod(worktree, 0o755)
    }
  })

  it('applies to the lsof path, and still counts a plain checkout directory', async () => {
    const { root, repo, worktree, lock } = await setup()
    const noProc = join(root, 'no-proc')
    const run = (cwd: string) => async (_: string, args: string[]) =>
      args[0] === '-t' ? done('', 1) : done(`p1\nfcwd\nn${cwd}\n`)
    expect(await defaultGitProcessCheck(run(worktree), noProc)(repo, lock)).toBe(false)
    expect(await defaultGitProcessCheck(run(join(repo, 'sub')), noProc)(repo, lock)).toBe(true)
  })
})
