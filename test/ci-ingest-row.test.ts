import { describe, expect, it } from 'vitest'
import { rowOf } from '../src/ci/ingest.js'
import { envelope } from './helpers/wait.js'

const SHA = 'a'.repeat(40)

/** A `workflow_job` `completed` event whose summary carries every field, as the relay will. */
function job(fields: Record<string, unknown> = {}) {
  return envelope({
    id: `e${Math.random()}`,
    event: 'workflow_job',
    action: 'completed',
    repo: 'example-org/example-repo',
    workflow: 'CI',
    job: 'test',
    runId: 77,
    runAttempt: 1,
    headSha: SHA,
    headRef: 'main',
    conclusion: 'success',
    ...fields,
  })
}

const body = {
  workflow_job: {
    name: 'lint',
    workflow_name: 'CI',
    run_id: 78,
    run_attempt: 2,
    head_sha: SHA,
    head_branch: 'main',
    conclusion: 'failure',
    completed_at: '2026-01-02T03:00:00Z',
  },
}

describe('ledger row from a workflow_job event', () => {
  it('prefers the summary over the payload and falls back to receivedAt', () => {
    const event = job({ payload: body }) as never
    expect(rowOf(event)).toMatchObject({
      job: 'test',
      runId: 77,
      runAttempt: 1,
      conclusion: 'success',
    })
    expect(rowOf(event)).toMatchObject({ completedAt: '2026-01-02T03:00:00Z' })
    expect(rowOf(job() as never)).toMatchObject({ completedAt: '2026-01-02T03:04:05Z' })
  })

  it('has no row for an event without a repository', () => {
    expect(rowOf(job({ repo: null }) as never)).toBeUndefined()
  })
})
