import { hitBlockers, scanDiff } from '../diffcheck/index.js'
import type { RunProcess } from '../state/process.js'
import { readDiff } from './classify-gh.js'

/**
 * Blockers from the always-human and flake-fix trade-off checks over the pull request's diff. A
 * diff that cannot be read whole is a blocker too: the checks did not run, so nothing may merge.
 */
export async function diffBlockers(
  run: RunProcess,
  repository: string,
  number: number,
): Promise<string[]> {
  try {
    return hitBlockers(scanDiff(await readDiff(run, repository, number)))
  } catch (err) {
    return [`The diff checks could not run: ${(err as Error).message}`]
  }
}
