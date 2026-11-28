import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultGitProcessCheck, scanProc } from '../src/cli/git-process.js'
import { done } from './helpers/loop.js'

const roots: string[] = []

async function fakeProc() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'supervisor-proc-')))
  roots.push(root)
  const repo = join(root, 'repo')
  await mkdir(repo)
  const proc = join(root, 'proc')
  await mkdir(proc)
  const process = async (pid: string, comm: string | undefined, cwd?: string) => {
    await mkdir(join(proc, pid))
    if (comm !== undefined) await writeFile(join(proc, pid, 'comm'), `${comm}\n`)
    if (cwd !== undefined) await symlink(cwd, join(proc, pid, 'cwd'))
  }
  return { repo, proc, process, root }
}

const neverRun = async (): Promise<never> => {
  throw new Error('lsof must not run')
}

describe('git process detection', () => {
  afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
  })

  it('finds a git process whose cwd is in the repository, and ignores the rest', async () => {
    const { repo, proc, process, root } = await fakeProc()
    await process('self', 'git', repo)
    await process('1', 'node', repo)
    await process('2', undefined)
    await process('3', 'git', root)
    await process('4', 'git-remote-http', join(root, 'repo-other'))
    expect(await scanProc(repo, proc)).toBe(false)
    await process('5', 'git-remote-http', join(repo, 'sub'))
    expect(await scanProc(repo, proc)).toBe(true)
  })

  it('treats a git process with an unreadable cwd as running in the repository', async () => {
    const { repo, proc, process } = await fakeProc()
    await process('7', 'git')
    expect(await scanProc(repo, proc)).toBe(true)
  })

  it('matches the repository itself and uses the default check on the real path', async () => {
    const { repo, proc, process } = await fakeProc()
    await process('8', 'git', repo)
    expect(await defaultGitProcessCheck(neverRun, proc)(repo)).toBe(true)
  })

  it('falls back to lsof without /proc and fails closed on any error', async () => {
    const { repo, root } = await fakeProc()
    const noProc = join(root, 'no-proc')
    const calls: string[][] = []
    const lsof = (result: ReturnType<typeof done>) => async (_: string, args: string[]) => {
      calls.push(args)
      return result
    }
    expect(await defaultGitProcessCheck(lsof(done('', 1)), noProc)(repo)).toBe(false)
    expect(calls[0]).toEqual(['-a', '-c', 'git', '-d', 'cwd', '-Fn'])
    const listing = `p1\nfcwd\nn${join(root, 'x')}\np2\nfcwd\nn${repo}\n`
    expect(await defaultGitProcessCheck(lsof(done(listing)), noProc)(repo)).toBe(true)
    expect(await defaultGitProcessCheck(lsof(done(`p1\nn${root}\n`)), noProc)(repo)).toBe(false)
    expect(await defaultGitProcessCheck(lsof(done('', 2)), noProc)(repo)).toBe(true)
    expect(await defaultGitProcessCheck(neverRun, noProc)(repo)).toBe(true)
    expect(await defaultGitProcessCheck(neverRun, noProc)(join(root, 'nonexistent'))).toBe(true)
  })

  it('fails closed when /proc cannot be listed', async () => {
    const { repo, root } = await fakeProc()
    const notADirectory = join(root, 'file')
    await writeFile(notADirectory, '')
    expect(await defaultGitProcessCheck(neverRun, notADirectory)(repo)).toBe(true)
  })
})
