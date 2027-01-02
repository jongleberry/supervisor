import { reviewerFromConfig } from '../config/policy.js'
import { readReviews } from '../policy/classify-gh.js'
import { mapFinalReview } from '../policy/code-review.js'
import type { MergeContext } from './context.js'
import { StateError } from '../state/store.js'

interface Layer {
  pr: number
  headRefOid: string
}

function refuse(message: string): never {
  throw new StateError(`merge-stack: ${message}`)
}

/** The trusted reviewer: `--reviewer`, else `finalReview.reviewer`; refused when neither is set. */
export async function trustedReviewer(
  reviewerArg: string | undefined,
  ctx: MergeContext,
): Promise<string> {
  const reviewer = reviewerArg ?? (await reviewerFromConfig(ctx.env, process.cwd()))
  if (!reviewer) {
    refuse('no trusted reviewer: pass --reviewer or set finalReview.reviewer')
  }
  return reviewer
}

/**
 * The review each open layer is recorded with: the newest final review by the trusted reviewer
 * (see `trustedReviewer`) must approve that layer's live head, found the way
 * `classify-collect` finds it. Refused, naming every layer that fails and why, unless all pass.
 */
export async function approvedReviews(
  repository: string,
  layers: Layer[],
  reviewer: string,
  ctx: MergeContext,
): Promise<Map<number, string>> {
  const approved = new Map<number, string>()
  const failures: string[] = []
  for (const { pr, headRefOid } of layers) {
    const head = headRefOid.toLowerCase()
    const mapped = mapFinalReview(await readReviews(ctx.run, repository, pr), head, reviewer)
    if (typeof mapped === 'string') {
      failures.push(`${repository}#${pr}: ${mapped}`)
    } else if (mapped.value === 'pass') {
      approved.set(pr, `${reviewer} approved ${head.slice(0, 12)}`)
    } else {
      failures.push(
        `${repository}#${pr}: the latest final review from ${reviewer} is not an approval`,
      )
    }
  }
  if (failures.length > 0) {
    const named = failures.join('; ')
    refuse(
      `${reviewer} has not approved every layer at its live head, so nothing is recorded: ${named}`,
    )
  }
  return approved
}
