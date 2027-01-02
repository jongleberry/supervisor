import type { PullCheckResult } from './pull-check.js'
import { resolveRequestedPolicy, type PolicyFlags } from './resolve.js'
import {
  runPullCheck,
  type ClassifiersInput,
  type PullCheckDeps,
  type PullCheckRequest,
} from './run-check.js'

/** What a caller chose for one check; what it leaves out comes from the supervisor config. */
export interface RequestedPolicy extends PolicyFlags {
  classifiersUnavailable?: readonly string[]
}

/** The request a check of one pull request runs with. */
export async function pullCheckRequest(
  repository: string,
  number: string,
  classifiers: ClassifiersInput | undefined,
  flags: RequestedPolicy,
  deps: PullCheckDeps,
  reviewer?: string,
): Promise<PullCheckRequest> {
  const source = await resolveRequestedPolicy(deps.env, deps.cwd, repository, flags)
  return {
    repository,
    pr: Number(number),
    ...source,
    ...(classifiers ? { classifiers } : {}),
    ...(flags.classifiersUnavailable?.length
      ? { classifiersUnavailable: flags.classifiersUnavailable }
      : {}),
    ...(reviewer ? { reviewer } : {}),
  }
}

/**
 * The check of one pull request, as `supervisor policy check <owner>/<repo> <N> --json` prints it.
 * With no `dir` or `repoDir` in `flags` the policy comes from the supervisor config alone.
 */
export async function pullCheckResult(
  repository: string,
  number: string,
  classifiers: ClassifiersInput | undefined,
  flags: RequestedPolicy,
  deps: PullCheckDeps,
  reviewer?: string,
): Promise<PullCheckResult> {
  const request = await pullCheckRequest(repository, number, classifiers, flags, deps, reviewer)
  return await runPullCheck(request, deps)
}
