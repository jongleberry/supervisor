import type { RunProcess } from '../state/process.js'
import { removedScripts, type Surfaces } from './diff-surfaces.js'
import { ghJson, PrToolError, runGh } from './gh-client.js'

/** The manifest at a ref: empty when it does not exist there, a thrown error on any other failure. */
async function readFileAt(run: RunProcess, repo: string, path: string, ref: string) {
  try {
    return await runGh(
      run,
      [
        'api',
        `repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`,
        '-H',
        'Accept: application/vnd.github.raw',
      ],
      'api contents',
    )
  } catch (error) {
    if (error instanceof PrToolError && error.code === 'not-found') return ''
    throw error
  }
}

/**
 * Adds scripts removed from changed package.json files, read at the merge base (so scripts the
 * base branch gained after the PR branched do not count) and the head. A manifest that cannot be
 * read or parsed, or refs that cannot be looked up, are skipped with a warning, never reported as
 * all scripts removed.
 */
export async function withRemovedScripts(
  run: RunProcess,
  repository: string,
  pr: number,
  surfaces: Surfaces,
): Promise<{ surfaces: Surfaces; warnings: string[] }> {
  if (surfaces.packageJsons.length === 0) return { surfaces, warnings: [] }
  let head: string
  let mergeBase: string
  try {
    const raw = await ghJson(
      run,
      ['api', `repos/${repository}/pulls/${pr}`, '--jq', '{base: .base.sha, head: .head.sha}'],
      'api pull refs',
    )
    const refs = raw as { base: string; head: string }
    head = refs.head
    mergeBase = (
      await runGh(
        run,
        [
          'api',
          `repos/${repository}/compare/${refs.base}...${head}`,
          '--jq',
          '.merge_base_commit.sha',
        ],
        'api compare',
      )
    ).trim()
  } catch (error) {
    // Only the removed-script surfaces need the refs; the other surfaces are still searched.
    return {
      surfaces,
      warnings: [`Removed scripts were not checked: ${(error as Error).message}`],
    }
  }
  const scripts: string[] = []
  const warnings: string[] = []
  for (const { before: from, after: to } of surfaces.packageJsons) {
    try {
      const before = await readFileAt(run, repository, from, mergeBase)
      scripts.push(...removedScripts(before, await readFileAt(run, repository, to, head)))
    } catch (error) {
      warnings.push(`Removed scripts of ${to} were not checked: ${(error as Error).message}`)
    }
  }
  return { surfaces: { ...surfaces, scripts }, warnings }
}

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
  const listed = await run('git', ['ls-tree', '--full-tree', '--name-only', ref, '--', path], {
    cwd,
  })
  if (listed.code !== 0) return undefined
  if (listed.stdout.trim() === '') return ''
  const done = await run('git', ['show', `${ref}:${path}`], { cwd })
  return done.code === 0 ? done.stdout : undefined
}

/**
 * Adds scripts removed from changed package.json files between the merge base and `head`. A
 * manifest that cannot be read is skipped with a warning, never reported as all scripts removed.
 */
export async function withLocalRemovedScripts(
  run: RunProcess,
  surfaces: Surfaces,
  base: string,
  head: string,
  cwd: string,
): Promise<Surfaces> {
  if (surfaces.packageJsons.length === 0) return surfaces
  const mergeBase = await run('git', ['merge-base', base, head], { cwd })
  if (mergeBase.code !== 0) return surfaces
  const from = mergeBase.stdout.trim()
  const scripts: string[] = []
  const warnings = [...surfaces.warnings]
  for (const { before: oldPath, after: newPath } of surfaces.packageJsons) {
    // A path missing on a side (added or deleted manifest) reads as empty; an unparseable
    // manifest contributes no scripts.
    const before = await gitShow(run, cwd, from, oldPath)
    const after = await gitShow(run, cwd, head, newPath)
    if (before === undefined || after === undefined) {
      warnings.push(`Removed scripts of ${newPath} were not checked: git show failed.`)
      continue
    }
    try {
      scripts.push(...removedScripts(before, after))
    } catch {
      continue
    }
  }
  return { ...surfaces, scripts, warnings }
}
