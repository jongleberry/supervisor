import type { RunProcess } from '../state/process.js'
import { removedScripts, type Surfaces } from './diff-surfaces.js'
import { ghJson, runGh } from './gh-client.js'

/** The manifest at a ref: empty when it does not exist there, a thrown error on any other failure. */
async function readFileAt(run: RunProcess, repo: string, path: string, ref: string) {
  try {
    return await runGh(
      run,
      [
        'api',
        `repos/${repo}/contents/${path}?ref=${ref}`,
        '-H',
        'Accept: application/vnd.github.raw',
      ],
      'api contents',
    )
  } catch (error) {
    if (/\bHTTP 404\b|\bNot Found\b/.test((error as Error).message)) return ''
    throw error
  }
}

/**
 * Adds scripts removed from changed package.json files, read at the PR base and head. A
 * manifest that cannot be read is skipped with a warning, never reported as all scripts removed.
 */
export async function withRemovedScripts(
  run: RunProcess,
  repository: string,
  pr: number,
  surfaces: Surfaces,
): Promise<{ surfaces: Surfaces; warnings: string[] }> {
  if (surfaces.packageJsons.length === 0) return { surfaces, warnings: [] }
  const raw = await ghJson(
    run,
    ['api', `repos/${repository}/pulls/${pr}`, '--jq', '{base: .base.sha, head: .head.sha}'],
    'api pull refs',
  )
  const { base, head } = raw as { base: string; head: string }
  const scripts: string[] = []
  const warnings: string[] = []
  for (const path of surfaces.packageJsons) {
    try {
      const before = await readFileAt(run, repository, path, base)
      scripts.push(...removedScripts(before, await readFileAt(run, repository, path, head)))
    } catch (error) {
      warnings.push(`Removed scripts of ${path} were not checked: ${(error as Error).message}`)
    }
  }
  return { surfaces: { ...surfaces, scripts }, warnings }
}

async function gitShow(run: RunProcess, cwd: string, spec: string): Promise<string | undefined> {
  const done = await run('git', ['show', spec], { cwd })
  return done.code === 0 ? done.stdout : undefined
}

/** Adds scripts removed from changed package.json files between the merge base and `head`. */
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
  for (const path of surfaces.packageJsons) {
    const before = await gitShow(run, cwd, `${from}:${path}`)
    const after = await gitShow(run, cwd, `${head}:${path}`)
    if (before !== undefined && after !== undefined) scripts.push(...removedScripts(before, after))
  }
  return { ...surfaces, scripts }
}
