import { afterEach, describe, expect, it } from 'vitest'
import { readLedger } from '../src/ci/ledger.js'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import {
  decodeCursor,
  envelope,
  makeWorld,
  ORG_ONLY,
  type RelayReply,
  type RelayRequest,
} from './helpers/wait.js'

const SHA = 'a'.repeat(40)
const INGEST = ['ci', 'ingest', '--json']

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

/** An event as the relay sends it today: the job fields only in the payload. */
function bare(fields: Record<string, unknown> = {}) {
  return job({
    workflow: null,
    job: undefined,
    runId: null,
    runAttempt: undefined,
    headSha: null,
    headRef: null,
    conclusion: null,
    payloadOmitted: 'not_requested',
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

afterEach(cleanupLoops)

async function ingest(replies: RelayReply[] | ((req: RelayRequest) => RelayReply)) {
  const loop = await makeLoop(ORG_ONLY)
  const world = makeWorld({ replies })
  const result = await loop.cli(INGEST, world.run, undefined, world.io)
  return { loop, world, result, json: result.code === 0 ? JSON.parse(result.stdout) : undefined }
}

async function ledger(loop: Awaited<ReturnType<typeof makeLoop>>) {
  return await readLedger(loop.stateDir)
}

describe('supervisor ci ingest', () => {
  it('appends rows from the relay summary, deduped, and stores the cursor', async () => {
    const { loop, world, json } = await ingest([
      { events: [job(), job(), job({ job: 'lint', conclusion: 'failure' })], cursor: 'c1' },
      { events: [], cursor: 'c2' },
    ])
    expect(json).toMatchObject({ events: 3, rowsAdded: 2, gap: false, skipped: 0 })
    const stored = await ledger(loop)
    expect(decodeCursor(stored.relayCursor!).sk).toBe('c2')
    expect(stored.rows).toMatchObject([
      { repository: 'example-org/example-repo', workflow: 'CI', job: 'test', runId: 77 },
      { job: 'lint', conclusion: 'failure', runAttempt: 1, headSha: SHA, branch: 'main' },
    ])
    expect(world.requests[0]!.url).toContain('payload=0')
    expect(world.requests.every((req) => !req.url.includes('payload=1'))).toBe(true)
  })

  it('resumes from the stored cursor', async () => {
    const { loop } = await ingest([{ events: [job()], cursor: 'c1' }, { events: [] }])
    const before = decodeCursor((await ledger(loop)).relayCursor!).sk
    const world = makeWorld({ replies: [{ events: [] }] })
    await loop.cli(INGEST, world.run, undefined, world.io)
    expect(world.requests[0]!.after).toBe(before)
  })

  it('asks for the payload only when a summary lacks the job fields, and reads the payload', async () => {
    const seen: string[] = []
    const { loop, json } = await ingest((req) => {
      seen.push(req.url.includes('payload=0') ? 'summary' : 'payload')
      const first = seen.length % 2 === 1
      if (!first) return { events: [] }
      const withPayload = !req.url.includes('payload=0')
      return { events: [withPayload ? bare({ payload: body, payloadOmitted: undefined }) : bare()] }
    })
    expect(seen[0]).toBe('summary')
    expect(seen).toContain('payload')
    expect(json).toMatchObject({ events: 1, rowsAdded: 1, skipped: 0 })
    expect((await ledger(loop)).rows).toMatchObject([
      {
        job: 'lint',
        workflow: 'CI',
        runId: 78,
        runAttempt: 2,
        completedAt: '2026-01-02T03:00:00Z',
      },
    ])
  })

  it('leaves out an event the relay cannot name, a skipped job and a feature branch', async () => {
    const { loop, json } = await ingest([
      {
        events: [
          job({ job: undefined, payloadOmitted: 'too_large' }),
          job({ conclusion: 'skipped', job: 'docs' }),
          job({ headRef: 'feature', job: 'wip' }),
          job({ headRef: 'gh-readonly-queue/main/pr-1-abc', job: 'queued' }),
        ],
      },
      { events: [] },
    ])
    expect(json).toMatchObject({ events: 4, rowsAdded: 1, skipped: 1 })
    expect((await ledger(loop)).rows.map((row) => row.job)).toEqual(['queued'])
  })

  it('reports a relay gap and still moves the cursor', async () => {
    const { loop, json, result } = await ingest([
      { events: [], gap: true, cursor: 'c9' },
      { events: [] },
    ])
    expect(json.gap).toBe(true)
    expect(decodeCursor((await ledger(loop)).relayCursor!).sk).toBe('c9')
    expect(result.code).toBe(0)
    const world = makeWorld({ replies: [{ events: [], gap: true }, { events: [] }] })
    const text = await loop.cli(['ci', 'ingest'], world.run, undefined, world.io)
    expect(text.stdout).toContain('relay history was cut off')
  })

  it('uses the default timeout and sleep when the io gives none', async () => {
    const loop = await makeLoop(ORG_ONLY)
    const world = makeWorld({ replies: [{ events: [] }] })
    const result = await loop.cli(INGEST, world.run, undefined, { fetch: world.fetch })
    expect(result.code).toBe(0)
  })

  it('prints a plain summary line', async () => {
    const loop = await makeLoop(ORG_ONLY)
    const world = makeWorld({ replies: [{ events: [job()] }, { events: [] }] })
    const result = await loop.cli(['ci', 'ingest'], world.run, undefined, world.io)
    expect(result.stdout).toBe('1 events, 1 rows added, 0 skipped\n')
  })

  it('keeps the old cursor when the relay returned no batch', async () => {
    const { loop } = await ingest([{ events: [job()], cursor: 'c1' }, { events: [] }])
    const before = (await ledger(loop)).relayCursor
    const world = makeWorld({ replies: ['abort'] })
    const result = await loop.cli(INGEST, world.run, undefined, world.io)
    expect(result.code).toBe(0)
    expect((await ledger(loop)).relayCursor).toBe(before)
  })

  it('fails with exit 1 after repeated relay errors, and for an unreachable configuration', async () => {
    const loop = await makeLoop(ORG_ONLY)
    const world = makeWorld({ replies: () => new Error('boom') })
    const failed = await loop.cli(INGEST, world.run, undefined, world.io)
    expect(failed.code).toBe(1)
    expect(failed.stderr).toContain('supervisor ci ingest: hook-harness: ')
    expect(failed.stderr).toContain('(boom)')
    delete loop.env.HOOK_HARNESS_URL
    delete loop.env.HOOK_HARNESS_TOKEN
    const missing = await loop.cli(INGEST, world.run, undefined, world.io)
    expect(missing.code).toBe(1)
    expect(missing.stderr).toContain('supervisor ci ingest: hook-harness: ')
  })
})
