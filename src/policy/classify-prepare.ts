import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { alwaysHumanExclusionsFromConfig, checkoutFromConfig } from '../config/policy.js'
import { readChangedDiff } from '../diff/index.js'
import {
  buildClassifierInput,
  INPUT_TOO_LARGE,
  MAX_INPUT_BYTES,
} from '../diffcheck/classifier-input.js'
import { FactsError } from '../lib/gh-api.js'
import { loadClassifierDef } from './classifier-def.js'
import { classifierRoot, findClassifiers, usesCodeReview } from './classify-find.js'
import type { FoundClassifier } from './classify-find.js'
import { readHead } from './classify-gh.js'
import { hitEntries } from './classify-hits.js'
import { manifestPath, type Manifest, type ManifestEntry } from './classify-manifest.js'
import {
  assertPullTarget,
  loadPolicySet,
  type PullCheckDeps,
  type PullPolicySource,
} from './run-check.js'

/** What the classifier functions run and read: a policy check without pr-shepherd. */
export type ClassifyDeps = Omit<PullCheckDeps, 'shepherdStatus'>

export interface PrepareRequest extends PullPolicySource {
  repository: string
  pr: number
  /**
   * The directory that gets the manifest and one input file per classifier. Each classifier function
   * reads a relative one from the directory the process runs in, not from `cwd`.
   */
  out: string
}

async function definedEntry(
  { name, classifiers, error }: FoundClassifier,
  diff: string,
  out: string,
): Promise<ManifestEntry> {
  try {
    if (error) throw new Error(error)
    const def = await loadClassifierDef(classifiers, name)
    const input = join(out, `${name}.md`)
    const answer = join(out, `${name}.answer.json`)
    const text = buildClassifierInput(name, def, diff)
    if (Buffer.byteLength(text) > MAX_INPUT_BYTES) {
      return { name, error: INPUT_TOO_LARGE, oversized: true }
    }
    await writeFile(input, text)
    await rm(answer, { force: true })
    return { name, input, answer, model: def.model, outputs: def.outputs }
  } catch (err) {
    return { name, error: (err as Error).message }
  }
}

/**
 * Writes the input of each classifier a policy check of this head needs, and the manifest that
 * lists them. It throws when the pull request gets a new head meanwhile.
 */
export async function prepareClassifiers(
  request: PrepareRequest,
  { env, cwd, runProcess }: ClassifyDeps,
): Promise<Manifest> {
  const { repository, pr } = request
  assertPullTarget(repository, pr)
  const policies = await loadPolicySet(request, env, cwd)
  const head = await readHead(runProcess, repository, pr)
  const repoDir = request.repoDir ?? (await checkoutFromConfig(env, cwd, repository))
  const diff = await readChangedDiff(runProcess, { repository, pr, head, repoDir, env })
  if ((await readHead(runProcess, repository, pr)) !== head) {
    throw new FactsError(`${repository}#${pr} got a new head while its diff was read`)
  }
  const out = resolve(request.out)
  await mkdir(out, { recursive: true })
  const classifiers: ManifestEntry[] = []
  for (const found of findClassifiers(policies, classifierRoot(request))) {
    classifiers.push(await definedEntry(found, diff, out))
  }
  const exclusions = await alwaysHumanExclusionsFromConfig(env, cwd)
  classifiers.push(...(await hitEntries(diff, out, { repository, exclusions })))
  const manifest: Manifest = {
    pull: { repository, number: pr, head },
    classifiers,
    ...(usesCodeReview(policies) ? { codeReview: true } : {}),
  }
  await writeFile(manifestPath(out), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}
