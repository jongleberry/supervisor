import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultGitProcessCheck, scanFds, scanProc } from '../src/cli/git-process.js'
import { done } from './helpers/loop.js'

const roots: string[] = []

async function fakeProc() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'supervisor-proc-')))
  roots.push(root)
  const repo = join(root, 'repo')
  await mkdir(repo)
  const lock = join(repo, 'config.lock')
  await writeFile(lock, '')
  const proc = join(root, 'proc')
  await mkdir(proc)
  const process = async (pid: string, comm: string | undefined, cwd?: string) => {
    await mkdir(join(proc, pid))
    if (comm !== undefined) await writeFile(join(proc, pid, 'comm'), `${comm}\n`)
    if (cwd !== undefined) await symlink(cwd, join(proc, pid, 'cwd'))
  }
  return { repo, proc, process, root, lock }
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
    const { repo, proc, process, lock } = await fakeProc()
    await process('8', 'git', repo)
    expect(await defaultGitProcessCheck(neverRun, proc)(repo, lock)).toBe(true)
  })

  it('falls back to lsof without /proc and fails closed on any error', async () => {
    const { repo, root, lock } = await fakeProc()
    const noProc = join(root, 'no-proc')
    const calls: string[][] = []
    const lsof = (result: ReturnType<typeof done>) => async (_: string, args: string[]) => {
      calls.push(args)
      return args[0] === '-t' ? done('', 1) : result
    }
    expect(await defaultGitProcessCheck(lsof(done('', 1)), noProc)(repo, lock)).toBe(false)
    expect(calls[0]).toEqual(['-a', '-c', 'git', '-d', 'cwd', '-Fn'])
    const listing = `p1\nfcwd\nn${join(root, 'x')}\np2\nfcwd\nn${repo}\n`
    expect(await defaultGitProcessCheck(lsof(done(listing)), noProc)(repo, lock)).toBe(true)
    expect(await defaultGitProcessCheck(lsof(done(`p1\nn${root}\n`)), noProc)(repo, lock)).toBe(
      false,
    )
    expect(await defaultGitProcessCheck(lsof(done('', 2)), noProc)(repo, lock)).toBe(true) // cwd lookup fails
    expect(await defaultGitProcessCheck(neverRun, noProc)(repo, lock)).toBe(true)
    expect(await defaultGitProcessCheck(neverRun, noProc)(join(root, 'nonexistent'), lock)).toBe(
      true,
    )
  })

  it('does not read an empty lsof status 1 as idle when it printed a diagnostic', async () => {
    const { repo, root, lock } = await fakeProc()
    const noProc = join(root, 'no-proc')
    const warn = async () => done('', 1, 'lsof: WARNING: cannot stat file system')
    expect(await defaultGitProcessCheck(warn, noProc)(repo, lock)).toBe(true)
    const lockWarn = async (_: string, args: string[]) =>
      args[0] === '-t' ? done('', 1, 'lsof: WARNING') : done('', 1)
    expect(await defaultGitProcessCheck(lockWarn, noProc)(repo, lock)).toBe(true)
  })

  it('fails closed when a process name cannot be read', async () => {
    const { repo, proc, process } = await fakeProc()
    await process('9', undefined)
    await mkdir(join(proc, '9', 'comm'))
    expect(await scanProc(repo, proc)).toBe(true)
  })

  it('fails closed when /proc cannot be listed', async () => {
    const { repo, root, lock } = await fakeProc()
    const notADirectory = join(root, 'file')
    await writeFile(notADirectory, '')
    expect(await defaultGitProcessCheck(neverRun, notADirectory)(repo, lock)).toBe(true)
  })

  it('finds a process that holds the lock file open, wherever its cwd is', async () => {
    const { repo, proc, process, root, lock } = await fakeProc()
    await process('1', 'git', root)
    await process('2', 'node')
    await mkdir(join(proc, '2', 'fd'))
    await symlink(join(root, 'elsewhere'), join(proc, '2', 'fd', '0'))
    await symlink('socket:[1]', join(proc, '2', 'fd', '1'))
    expect(await scanFds(lock, proc)).toBe(false)
    expect(await defaultGitProcessCheck(neverRun, proc)(repo, lock)).toBe(false)
    await mkdir(join(proc, '1', 'fd'))
    await symlink(lock, join(proc, '1', 'fd', '4'))
    expect(await scanFds(lock, proc)).toBe(true)
    expect(await defaultGitProcessCheck(neverRun, proc)(repo, lock)).toBe(true)
  })

  it('counts an unreadable fd directory or entry of a git process as holding the lock', async () => {
    const { proc, process, lock } = await fakeProc()
    await process('1', 'git-remote-http')
    await writeFile(join(proc, '1', 'fd'), '')
    expect(await scanFds(lock, proc)).toBe(true)
    await rm(join(proc, '1', 'fd'))
    await mkdir(join(proc, '1', 'fd'))
    await writeFile(join(proc, '1', 'fd', '3'), '')
    expect(await scanFds(lock, proc)).toBe(true)
    await rm(join(proc, '1', 'fd', '3'))
    await symlink(join(proc, 'nowhere'), join(proc, '1', 'fd', '3'))
    expect(await scanFds(lock, proc)).toBe(false)
  })

  it('skips an unreadable non-git process, but not one it cannot identify', async () => {
    const { proc, process, lock } = await fakeProc()
    await process('1', 'sshd')
    await writeFile(join(proc, '1', 'fd'), '')
    expect(await scanFds(lock, proc)).toBe(false)
    await process('2', undefined)
    await writeFile(join(proc, '2', 'fd'), '')
    expect(await scanFds(lock, proc)).toBe(true)
  })

  it("skips other users' processes, whose fds are unreadable", async () => {
    const { proc, process, lock } = await fakeProc()
    await process('1', 'git')
    await writeFile(join(proc, '1', 'fd'), '')
    const other = globalThis.process.getuid!() + 1
    expect(await scanFds(lock, proc, other)).toBe(false)
    expect(await scanFds(lock, proc)).toBe(true)
  })

  it('asks lsof who holds the lock file without /proc', async () => {
    const { repo, root, lock } = await fakeProc()
    const noProc = join(root, 'no-proc')
    const run = (holders: string) => async (_: string, args: string[]) =>
      args[0] === '-t' ? done(holders, holders ? 0 : 1) : done('', 1)
    expect(await defaultGitProcessCheck(run('123\n'), noProc)(repo, lock)).toBe(true)
    expect(await defaultGitProcessCheck(run(''), noProc)(repo, lock)).toBe(false)
    expect(await defaultGitProcessCheck(run(' \n'), noProc)(repo, lock)).toBe(false)
    const failing = async (_: string, args: string[]) =>
      args[0] === '-t' ? done('', 2) : done('', 1)
    expect(await defaultGitProcessCheck(failing, noProc)(repo, lock)).toBe(true)
  })
})
