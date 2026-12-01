import { lstat, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { LoopConfig } from '../config/types.js'
import type { GitProcessCheck } from './git-process.js'

/** A non-empty lock at least this old, with no holder, is stale. */
export const STALE_SECONDS = 600
/** A 0-byte lock is stale only once it is this old (git creates it empty, then fills it). */
export const EMPTY_STALE_SECONDS = 60

export interface LockReport {
  repo: string
  path: string
  size: number
  mtime: string
  mode: string
  ageSeconds: number
  gitProcess: boolean
  removable: boolean
  removed: boolean
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory()
  } catch {
    return false
  }
}

async function listDir(path: string): Promise<string[]> {
  try {
    return await readdir(path)
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return []
    throw error
  }
}

/**
 * Each `<checkoutRoot>/<name>` that is a git checkout and that a scope's repos select. A checkout
 * that any selecting scope has in `report` mode is `report`: nothing in it is deleted.
 */
export async function findCheckouts(
  scopes: LoopConfig['scopes'],
): Promise<Map<string, { repo: string; report: boolean }>> {
  const found = new Map<string, { repo: string; report: boolean }>()
  for (const scope of scopes) {
    if (scope.checkoutRoot === undefined) continue
    const wanted = scope.repos === '*' ? undefined : scope.repos.map((name) => name.toLowerCase())
    const excluded = (scope.excludedRepos ?? []).map((name) => name.toLowerCase())
    for (const name of (await listDir(scope.checkoutRoot)).sort()) {
      const lower = name.toLowerCase()
      if ((wanted && !wanted.includes(lower)) || excluded.includes(lower)) continue
      const dir = join(scope.checkoutRoot, name)
      if (!(await isDir(join(dir, '.git')))) continue
      const report = scope.mode === 'report' || found.get(dir)?.report === true
      found.set(dir, { repo: `${scope.owner}/${name}`, report })
    }
  }
  return found
}

/** Reports (and with `remove`, deletes the safe ones among) the `.git/*.lock` files of the checkouts. */
export async function checkGitLocks(
  scopes: LoopConfig['scopes'],
  now: Date,
  gitProcess: GitProcessCheck,
  remove: boolean,
): Promise<LockReport[]> {
  const reports: LockReport[] = []
  for (const [dir, { repo, report }] of await findCheckouts(scopes)) {
    const gitDir = join(dir, '.git')
    const locks: { path: string; size: number; mtimeMs: number; mode: string }[] = []
    for (const name of (await listDir(gitDir)).filter((entry) => entry.endsWith('.lock')).sort()) {
      const path = join(gitDir, name)
      let info
      try {
        info = await lstat(path)
      } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') continue // git removed it meanwhile
        throw error
      }
      if (info.isFile())
        locks.push({
          path,
          size: info.size,
          mtimeMs: info.mtimeMs,
          mode: (info.mode & 0o7777).toString(8).padStart(4, '0'),
        })
    }
    if (locks.length === 0) continue
    for (const lock of locks) {
      const active = await gitProcess(dir, lock.path)
      const ageSeconds = Math.max(0, Math.floor((now.getTime() - lock.mtimeMs) / 1000))
      const removable =
        !active && ageSeconds >= (lock.size === 0 ? EMPTY_STALE_SECONDS : STALE_SECONDS)
      const deleted = remove && removable && !report
      if (deleted) await rm(lock.path, { force: true })
      reports.push({
        repo,
        path: lock.path,
        size: lock.size,
        mtime: new Date(lock.mtimeMs).toISOString(),
        mode: lock.mode,
        ageSeconds,
        gitProcess: active,
        removable,
        removed: deleted,
      })
    }
  }
  return reports
}
