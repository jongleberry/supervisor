import type { EventFilter } from 'hook-harness/client'
import type { LoopConfig } from '../config/types.js'

/**
 * The relay filters one wait asks for. Default-branch failures come from `workflow_run`, and every
 * pull request `closed` event is read for merges. Commit statuses and deployments are opt in:
 * `statusContexts` names the third-party contexts to watch, and `deploymentEnvironments` names the
 * deployment environments whose failures count (others, such as `github-pages`, are not deploys).
 * A status event carries no branch, so the loop checks the commit against the default branch
 * itself; a deployment is limited to `main` like `workflow_run`.
 */
export function waitFilters(eventWait: LoopConfig['eventWait'], reviewer?: string): EventFilter[] {
  const filters: EventFilter[] = [
    { event: 'workflow_run', action: 'completed', conclusion: 'failure', branch: 'main' },
    { event: 'pull_request', action: 'closed' },
  ]
  const { statusContexts, deploymentEnvironments } = eventWait
  if (statusContexts.length > 0) {
    filters.push({ event: 'status', conclusion: ['failure', 'error'], context: statusContexts })
  }
  if (deploymentEnvironments.length > 0) {
    filters.push({
      event: 'deployment_status',
      conclusion: ['failure', 'error'],
      branch: 'main',
      environment: deploymentEnvironments,
    })
  }
  if (reviewer) {
    filters.push({
      event: 'pull_request_review',
      action: 'submitted',
      sender: reviewerLogin(reviewer),
    })
  }
  return filters
}

/** GitHub sends App logins with a [bot] suffix. Keep a bare human login distinct. */
export function reviewerLogin(reviewer: string): string {
  return reviewer.replace(/^bot:(.+)$/i, '$1[bot]')
}
