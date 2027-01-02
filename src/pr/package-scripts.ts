import type { RunProcess } from '../state/process.js'
import { removedScripts, type Surfaces } from './diff-surfaces.js'

/**
 * The file at a ref: empty when the ref has no such path, undefined when git failed. `ls-tree`
 * succeeds with no output for a missing path, so no locale-dependent message is matched.
 */
async function gitShow(
  run: RunProcess,
  cwd: string,
  ref: string,
  path: string,
): Promise<string | undefined> {
  const listed = await run(
    'git',
    ['--literal-pathspecs', 'ls-tree', '--full-tree', '--name-only', ref, '--', path],
    { cwd },
  )
  if (listed.code !== 0) return undefined
  if (listed.stdout.trim() === '') return ''
  const done = await run('git', ['show', `${ref}:${path}`], { cwd })
  return done.code === 0 ? done.stdout : undefined
}

/**
 * Adds scripts removed from changed package.json files between the merge base and `head`. A
 * manifest that cannot be read is skipped with a warning, never reported as all scripts removed.
 */
export async function withRemovedScripts(
  run: RunProcess,
  surfaces: Surfaces,
  base: string,
  head: string,
  cwd: string,
): Promise<Surfaces> {
  if (surfaces.packageJsons.length === 0) return surfaces
  const mergeBase = await run('git', ['merge-base', base, head], { cwd })
  const warnings = [...surfaces.warnings]
  if (mergeBase.code !== 0) {
    warnings.push('Removed scripts were not checked: git merge-base failed.')
    return { ...surfaces, warnings }
  }
  const from = mergeBase.stdout.trim()
  const scripts: string[] = []
  for (const { before: oldPath, after: newPath } of surfaces.packageJsons) {
    // A path missing on a side (added or deleted manifest) reads as empty.
    const before = await gitShow(run, cwd, from, oldPath)
    const after = await gitShow(run, cwd, head, newPath)
    if (before === undefined || after === undefined) {
      warnings.push(`Removed scripts of ${newPath} were not checked: git show failed.`)
      continue
    }
    try {
      scripts.push(...removedScripts(before, after))
    } catch (error) {
      warnings.push(`Removed scripts of ${newPath} were not checked: ${(error as Error).message}`)
    }
  }
  return { ...surfaces, scripts, warnings }
}
