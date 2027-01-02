import { readClassifiers } from '../policy/check-input.js'
import { pullCheckResult } from '../policy/requested-check.js'
import { reviewerFromConfig } from '../config/policy.js'
import type { ShepherdAnswer, ShepherdStatus } from '../policy/facts-readiness.js'
import type { ClassifiersInput } from '../policy/run-check.js'
import type { PullCheckResult } from '../policy/pull-check.js'
import type { MergeContext } from './context.js'
import { dumps, type Json } from '../lib/json.js'
import { PULL_REF } from '../state/late-review.js'
import { StateError } from '../state/store.js'
import { logCheck, logHold, warnOnStderr } from '../policylog/store.js'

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
 * entry for it in the file is dropped; the check maps it from the reviews it reads once for the facts.
 */
async function fileClassifiers(path: string | undefined, head: string): Promise<ClassifiersInput> {
  const given = path === undefined ? { results: {} } : await readClassifiers(path)
  if (given.pull && given.pull.head.toLowerCase() !== head) {
    refuse(`--classifiers is for head ${given.pull.head}, not --head ${head}`)
  }
  const { 'claude/code_review': _forged, ...results } = given.results
  return { ...given, results }
}

/**
 * Run the policy check of the pull request here, from the supervisor config alone, and keep what the
 * merge record stores when it allows the merge of this head. The caller supplies no check.
 * `reviewerOverride` is the trusted reviewer the caller resolved, else the configured one.
 */
export async function checkedForRecord(
  pr: string,
  head: string,
  classifiers: string | undefined,
  ctx: MergeContext,
  reviewerOverride?: string,
  source: 'merge-record' | 'merge-stack' = 'merge-record',
) {
  const [, owner, repo, number] = PULL_REF.exec(pr)!
  const given = await fileClassifiers(classifiers, head)
  const reviewer = reviewerOverride ?? (await reviewerFromConfig(ctx.env, process.cwd()))
  // Only merge-stack lands a native stack layer, so only it asks for the layer without the one-PR
  // merge guard; `merge-record` keeps pr-shepherd's stack-layer refusal.
  let activeMerge: ShepherdAnswer | undefined
  const shepherdStatus: ShepherdStatus =
    source === 'merge-stack'
      ? async (pull, cwd) => {
          const answer = await ctx.shepherdStatus(pull, cwd, { stackMerge: true })
          if (answer.activeMerge === true) activeMerge = answer
          return answer
        }
      : ctx.shepherdStatus
  const check = await pullCheckResult(
    `${owner}/${repo}`,
    number!,
    given,
    { supervisorPolicy: false },
    { env: ctx.env, cwd: process.cwd(), runProcess: ctx.run, shepherdStatus },
    reviewer,
  )
  samePull(check, pr, head)
  const rules = appliedRules(check)
  try {
    allows(check)
    if (rules.length === 0) {
      refuse('the check names no rule that allowed the merge')
    }
  } catch (error) {
    // The check refused: nothing will be recorded, so log it now. An allowed check is logged by the
    // caller once it knows whether the record was written.
    await logCheck(ctx.dir, check, source, ctx.now(), warnOnStderr, false)
    // Only when the resolved step is `shepherd` (no blocker, hit or policy refusal came first) and
    // an active auto-merge request or queue entry held the layer: also record the hold, so `policy log --outcome held` finds it (the check row stays).
    if (activeMerge !== undefined && check.nextStep.action === 'shepherd') {
      const why = `pr-shepherd holds it at the first check: ${activeMerge.log ?? 'an auto-merge request or merge-queue entry is active'}`
      await logHold(ctx.dir, pr, head, ctx.now(), why, warnOnStderr)
    }
    throw error
  }
  const seats = check.seats.map(({ count, from, filledBy }) => ({ count, from, filledBy }))
  const readiness = { ready: true, action: check.readiness.action }
  const clearedHits = check.clearedHits
  return {
    rules,
    classifiers: check.classifiers,
    clearedHits,
    seats,
    readiness,
    check,
  } as unknown as Record<'rules' | 'classifiers' | 'clearedHits' | 'seats' | 'readiness', Json> & {
    check: PullCheckResult
  }
}
