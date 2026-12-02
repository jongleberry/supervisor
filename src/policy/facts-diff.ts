import { hitBlockers, scanDiff, uncertainOf, type Hit } from '../diffcheck/index.js'
import type { RunProcess } from '../state/process.js'
import { readDiff } from './classify-gh.js'

/** What the diff checks found: blockers that escalate, and uncertain hits a classifier is asked about. */
export interface DiffFindings {
  blockers: string[]
  uncertain: Hit[]
}

const failed = (err: unknown): DiffFindings => ({
  blockers: [`The diff checks could not run: ${(err as Error).message}`],
  uncertain: [],
})

/**
 * The always-human and flake-fix trade-off checks over a diff. Any escalating hit is a blocker, and then
 * no uncertain hit is asked about. A diff that cannot be read whole is a blocker too: the checks did
 * not run, so nothing may merge.
 */
export function diffFindings(diff: string): DiffFindings {
  try {
    const hits = scanDiff(diff)
    const blockers = hitBlockers(hits)
    return { blockers, uncertain: blockers.length > 0 ? [] : uncertainOf(hits) }
  } catch (err) {
    return failed(err)
  }
}

/** The findings over the pull request's diff, read whole. */
export async function readDiffFindings(
  run: RunProcess,
  repository: string,
  number: number,
): Promise<DiffFindings> {
  try {
    return diffFindings(await readDiff(run, repository, number))
  } catch (err) {
    return failed(err)
  }
}
