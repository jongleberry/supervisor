import { readdir, readFile, readlink, realpath } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { RunProcess } from '../state/process.js'

/** Answers whether a git process may be working in the repository; an error means "yes". */
export type GitProcessCheck = (repo: string) => Promise<boolean>

function inside(cwd: string, repo: string): boolean {
  return cwd === repo || cwd.startsWith(repo + sep)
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
    } catch {
      continue // the process exited while the scan ran
    }
    if (comm !== 'git' && !comm.startsWith('git-')) continue
    try {
      if (inside(await readlink(join(procRoot, pid, 'cwd')), repo)) return true
    } catch {
      return true
    }
  }
  return false
}

async function scanLsof(repo: string, run: RunProcess): Promise<boolean> {
  const result = await run('lsof', ['-a', '-c', 'git', '-d', 'cwd', '-Fn'])
  if (result.code === 1 && result.stdout === '') return false // lsof exits 1 when nothing matches
  if (result.code !== 0) throw new Error(`lsof exited ${result.code}`)
  return result.stdout
    .split('\n')
    .some((line) => line.startsWith('n') && inside(line.slice(1), repo))
}

/** `/proc` on Linux, `lsof` elsewhere; when neither works a git process may be running. */
export function defaultGitProcessCheck(run: RunProcess, procRoot = '/proc'): GitProcessCheck {
  return async (repo) => {
    try {
      const real = await realpath(repo)
      return (await scanProc(real, procRoot)) ?? (await scanLsof(real, run))
    } catch {
      return true
    }
  }
}
