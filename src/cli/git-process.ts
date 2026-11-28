import { readdir, readFile, readlink, realpath, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { ProcessResult, RunProcess } from '../state/process.js'

/** Answers whether git may be using the lock (a git process in the repository, or any holder of the file). */
export type GitProcessCheck = (repo: string, lockPath: string) => Promise<boolean>

function inside(cwd: string, repo: string): boolean {
  return cwd === repo || cwd.startsWith(repo + sep)
}

function isGitComm(comm: string): boolean {
  return comm === 'git' || comm.startsWith('git-')
}

/**
 * Scans `<procRoot>/<pid>/comm` for git processes and compares each one's working directory with
 * the repository. Returns undefined when there is no `procRoot` (not Linux). A git process whose
 * working directory cannot be read counts as inside the repository.
 */
export async function scanProc(repo: string, procRoot: string): Promise<boolean | undefined> {
  let entries: string[]
  try {
    entries = await readdir(procRoot)
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return undefined
    throw error
  }
  for (const pid of entries.filter((name) => /^\d+$/.test(name))) {
    let comm: string
    try {
      comm = (await readFile(join(procRoot, pid, 'comm'), 'utf8')).trim()
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') continue // the process exited
      return true // cannot tell what it is: it may be git
    }
    if (!isGitComm(comm)) continue
    try {
      if (inside(await readlink(join(procRoot, pid, 'cwd')), repo)) return true
    } catch {
      return true
    }
  }
  return false
}

/** lsof exits 1 with no output when nothing matches; any diagnostic means it could not tell. */
function noMatch(result: ProcessResult): boolean {
  return result.code === 1 && result.stdout === '' && result.stderr === ''
}

async function scanLsof(repo: string, run: RunProcess): Promise<boolean> {
  const result = await run('lsof', ['-a', '-c', 'git', '-d', 'cwd', '-Fn'])
  if (noMatch(result)) return false
  if (result.code !== 0) throw new Error(`lsof exited ${result.code}`)
  return result.stdout
    .split('\n')
    .some((line) => line.startsWith('n') && inside(line.slice(1), repo))
}

async function isGitProcess(procRoot: string, pid: string): Promise<boolean> {
  try {
    return isGitComm((await readFile(join(procRoot, pid, 'comm'), 'utf8')).trim())
  } catch {
    return true // cannot tell what it is: it may be git
  }
}

/**
 * True when a process of user `uid` holds an open descriptor on the lock file (git keeps it until
 * commit). Other users' processes are skipped: a lock in the user's checkout is held by the user's
 * own processes, and root's fds are unreadable. A process that exited mid-scan is skipped. A
 * process of `uid` whose fds cannot be read (a privilege-dropped helper such as sshd) is skipped
 * unless it is a git process, which then counts as holding the lock.
 */
export async function scanFds(
  lock: string,
  procRoot: string,
  uid = process.getuid!(),
): Promise<boolean> {
  for (const pid of (await readdir(procRoot)).filter((name) => /^\d+$/.test(name))) {
    try {
      if ((await stat(join(procRoot, pid))).uid !== uid) continue
      const fdDir = join(procRoot, pid, 'fd')
      for (const fd of await readdir(fdDir)) {
        if ((await readlink(join(fdDir, fd))) === lock) return true
      }
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') continue // the process exited
      if (await isGitProcess(procRoot, pid)) return true
    }
  }
  return false
}

async function lsofHoldsLock(lock: string, run: RunProcess): Promise<boolean> {
  const result = await run('lsof', ['-t', '--', lock])
  if (noMatch(result)) return false
  if (result.code !== 0) throw new Error(`lsof exited ${result.code}`)
  return result.stdout.trim() !== ''
}

/**
 * True when a git process has its working directory in the repository or any process holds the lock
 * file open. Uses `/proc` on Linux and `lsof` elsewhere; any error counts as "in use".
 */
export function defaultGitProcessCheck(run: RunProcess, procRoot = '/proc'): GitProcessCheck {
  return async (repo, lockPath) => {
    try {
      const real = await realpath(repo)
      const lock = await realpath(lockPath)
      const cwd = await scanProc(real, procRoot)
      if (cwd === undefined) return (await scanLsof(real, run)) || (await lsofHoldsLock(lock, run))
      return cwd || (await scanFds(lock, procRoot))
    } catch {
      return true
    }
  }
}
