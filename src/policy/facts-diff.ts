import {
  formatHit,
  hitBlockers,
  scanDiffDetailed,
  uncertainOf,
  type ExclusionScope,
  type Hit,
} from '../diffcheck/index.js'
import type { RunProcess } from '../state/process.js'
import { readChangedDiff, type PullDiffRequest } from '../pulldiff/index.js'

/**
 * What the diff checks found: blockers that escalate, uncertain hits a classifier is asked about,
 * and the always-human hits a configured exclusion dropped, listed so a person can audit them.
 */
export interface DiffFindings {
  blockers: string[]
  uncertain: Hit[]
  excluded: string[]
  /** Whether the diff only moves pinned actions; left out when the diff could not be read. */
  pinnedActionsOnly?: boolean
}

const failed = (err: unknown): DiffFindings => ({
  blockers: [`The diff checks could not run: ${(err as Error).message}`],
  uncertain: [],
  excluded: [],
})

/**
 * The always-human checks and the questions over a diff. Any escalating hit is a blocker, and then
 * no uncertain hit is asked about. A diff that cannot be read whole is a blocker too: the checks did
 * not run, so nothing may merge. A hit that the scope's exclusions cover is no blocker.
 */
export function diffFindings(diff: string, scope?: ExclusionScope): DiffFindings {
  try {
    const { hits, excluded, pinnedActionsOnly } = scanDiffDetailed(diff, undefined, scope)
    const blockers = hitBlockers(hits)
    return {
      blockers,
      uncertain: blockers.length > 0 ? [] : uncertainOf(hits),
      excluded: excluded.map(formatHit),
      pinnedActionsOnly,
    }
  } catch (err) {
    return failed(err)
  }
}

/** The findings over the pull request's diff, read whole. */
export async function readDiffFindings(
  run: RunProcess,
  request: PullDiffRequest,
  scope?: ExclusionScope,
): Promise<DiffFindings> {
  try {
    return diffFindings(await readChangedDiff(run, request), scope)
  } catch (err) {
    return failed(err)
  }
}
