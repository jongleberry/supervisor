import { pullCheckResult, readClassifiers } from '../cli/policy-check.js'
import { reviewerFromConfig } from '../config/policy.js'
import { readReviews } from '../policy/classify-gh.js'
import { mapFinalReview } from '../policy/code-review.js'
import type { ClassifiersInput } from '../policy/run-check.js'
import type { PullCheckResult } from '../policy/pull-check.js'
import type { StateContext } from './context.js'
import { dumps, type Json } from './json.js'
import { PULL_REF } from './late-review.js'
import { StateError } from './store.js'

export function refuse(message: string): never {
  throw new StateError(`merge-record: ${message}`)
}

interface Rule {
  purpose: string
  sourceFile: string
}

/** The distinct rules the check applied to any changed file, in the order it applied them. */
function appliedRules(check: PullCheckResult): Rule[] {
  const rules = new Map<string, Rule>()
  for (const file of check.files) {
    for (const { purpose, sourceFile } of file.rules) {
      rules.set(dumps([sourceFile, purpose]), { purpose, sourceFile })
    }
  }
  return [...rules.values()]
}

/** Refuse a result that is not of this pull request at this head. */
function samePull(check: PullCheckResult, wanted: string, head: string): void {
  const { repository, number } = check.pull
  const checked = `${repository}#${number}`
  if (checked.toLowerCase() !== wanted.toLowerCase()) {
    refuse(`the check is of ${checked}, not --pr ${wanted}`)
  }
  if (check.pull.head.toLowerCase() !== head) {
    refuse(`the check is of head ${check.pull.head}, not --head ${head}`)
  }
}

/** Refuse a result that does not allow the merge; the next step covers each, checked again here. */
function allows(check: PullCheckResult): void {
  const { nextStep, blockers, readiness, authorOnlyWarnings } = check
  if (nextStep.action !== 'merge') {
    const reason = 'reason' in nextStep && nextStep.reason ? ` (${nextStep.reason})` : ''
    refuse(`the check's next step is ${dumps(nextStep.action)}${reason}, not "merge"`)
  }
  if (blockers.length > 0) {
    refuse(`the check has blockers: ${dumps(blockers)}`)
  }
  if (!readiness.ready) {
    refuse(
      `pr-shepherd does not say the head is ready to merge (its action is ${dumps(readiness.action)})`,
    )
  }
  if (authorOnlyWarnings.length > 0) {
    refuse('the check has author-only warnings, so nobody but the author filled a seat')
  }
}

/**
 * The classifier results for the check. `repo/<name>` answers come from the file, on trust: only the
 * classifier skill's narrow subagents write them. `claude/code_review` is a fact on GitHub, so any
 * entry for it in the file is dropped and the result is mapped here from the reviews of the head.
 */
async function trustedClassifiers(
  path: string | undefined,
  repository: string,
  number: string,
  head: string,
  ctx: StateContext,
): Promise<ClassifiersInput> {
  const given = path === undefined ? { results: {} } : await readClassifiers(path)
  if (given.pull && given.pull.head.toLowerCase() !== head) {
    refuse(`--classifiers is for head ${given.pull.head}, not --head ${head}`)
  }
  const { 'claude/code_review': _forged, ...results } = given.results
  const reviewer = await reviewerFromConfig(ctx.env, process.cwd())
  if (reviewer) {
    const reviews = await readReviews(ctx.run, repository, Number(number))
    const mapped = mapFinalReview(reviews, head, reviewer)
    if (typeof mapped !== 'string') results['claude/code_review'] = mapped
  }
  return { ...given, results }
}

/**
 * Run the policy check of the pull request here, from the supervisor config alone, and keep what the
 * merge record stores when it allows the merge of this head. The caller supplies no check.
 */
export async function checkedForRecord(
  pr: string,
  head: string,
  classifiers: string | undefined,
  ctx: StateContext,
) {
  const [, owner, repo, number] = PULL_REF.exec(pr)!
  const repository = `${owner}/${repo}`
  const trusted = await trustedClassifiers(classifiers, repository, number!, head, ctx)
  const check = await pullCheckResult(
    repository,
    number!,
    trusted,
    { supervisorPolicy: false },
    { env: ctx.env, cwd: process.cwd(), runProcess: ctx.run, shepherdStatus: ctx.shepherdStatus },
  )
  samePull(check, pr, head)
  allows(check)
  const rules = appliedRules(check)
  if (rules.length === 0) {
    refuse('the check names no rule that allowed the merge')
  }
  const seats = check.seats.map(({ count, from, filledBy }) => ({ count, from, filledBy }))
  const readiness = { ready: true, action: check.readiness.action }
  return { rules, classifiers: check.classifiers, seats, readiness } as unknown as Record<
    'rules' | 'classifiers' | 'seats' | 'readiness',
    Json
  >
}
