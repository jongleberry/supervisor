import { pollEvents, resolveClient, type Envelope } from 'hook-harness/client'
import { addRows, readLedger, tracked, updateLedger, type LedgerRow } from './ledger.js'

/** The relay keeps 24 hours of events; an ingest with no cursor starts that far back. */
const RELAY_RETENTION_MS = 24 * 3_600_000
const TIMEOUT_MS = 60_000
const POLL_INTERVAL_MS = 1000
const MAX_CONSECUTIVE_ERRORS = 3
const FILTERS = [{ event: 'workflow_job', action: 'completed' }]

export class IngestError extends Error {}

/** `pollEvents` takes a transport that is absent, not undefined, to use its own. */
type Transport = {
  fetch?: typeof fetch
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export interface IngestOptions {
  dir: string
  env: Record<string, string | undefined>
  owners: string[]
  now: () => Date
  retentionDays: number
  fetch: typeof fetch | undefined
  sleep: ((ms: number, signal: AbortSignal) => Promise<void>) | undefined
  timeoutSignal: ((ms: number) => AbortSignal) | undefined
}

export interface IngestResult {
  events: number
  rowsAdded: number
  /** True when the relay's history no longer reached the stored cursor: run `ci scan`. */
  gap: boolean
  /** Events whose job, run or commit the relay did not name: they were left out. */
  skipped: number
}

type Fields = Record<string, unknown>

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined
const whole = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined

/**
 * A ledger row from one `workflow_job` event. The normalized summary comes first; the payload's
 * `workflow_job` fills what the summary leaves null. Returns `'payload'` when the payload would
 * fill a gap but was not requested, and undefined for an event that cannot make a row.
 */
export function rowOf(event: Envelope): LedgerRow | 'payload' | undefined {
  const summary = event as unknown as Fields
  const body = (event.payload as { workflow_job?: Fields } | undefined)?.workflow_job ?? {}
  const row = {
    repository: event.repo ?? undefined,
    workflow: text(event.workflow) ?? text(body.workflow_name),
    job: text(summary.job) ?? text(body.name),
    runId: whole(event.runId) ?? whole(body.run_id),
    runAttempt: whole(summary.runAttempt) ?? whole(body.run_attempt),
    headSha: text(event.headSha) ?? text(body.head_sha),
    branch: text(event.headRef) ?? text(body.head_branch),
    conclusion: text(event.conclusion) ?? text(body.conclusion),
    completedAt: text(body.completed_at) ?? event.receivedAt,
  }
  if (Object.values(row).some((value) => value === undefined)) {
    return event.payloadOmitted === 'not_requested' ? 'payload' : undefined
  }
  return row as LedgerRow
}

interface Drained {
  events: Envelope[]
  cursor: string | undefined
  gap: boolean
}

/** Poll every owner from `after` until one round of polls returns nothing new. */
async function drain(options: IngestOptions, after: string | null, payload: boolean) {
  const client = await resolveClient(options.env)
  const owners = new Set(options.owners.map((owner) => owner.toLowerCase()))
  const stream = pollEvents({
    ...client,
    owner: [...owners],
    filters: FILTERS,
    payload,
    ...(after === null ? {} : { after }),
    since: new Date(options.now().getTime() - RELAY_RETENTION_MS),
    intervalMs: POLL_INTERVAL_MS,
    signal: (options.timeoutSignal ?? AbortSignal.timeout)(TIMEOUT_MS),
    ...({ fetch: options.fetch, sleep: options.sleep } as Transport),
  })
  const drained: Drained = { events: [], cursor: undefined, gap: false }
  const idle = new Set<string>()
  let errors = 0
  for await (const batch of stream) {
    if ('error' in batch) {
      if (++errors >= MAX_CONSECUTIVE_ERRORS) throw batch.error
      continue
    }
    errors = 0
    drained.cursor = batch.cursor
    drained.gap ||= batch.gap
    drained.events.push(...batch.events)
    if (batch.events.length > 0) idle.clear()
    else idle.add(batch.owner.toLowerCase())
    if (idle.size >= owners.size) break
  }
  return drained
}

/**
 * Append the `workflow_job` `completed` events since the stored relay cursor to the ledger. The
 * payload is asked for only when a summary lacks a field it would fill, which it does until the
 * relay's summary carries the job fields.
 */
export async function ingestEvents(options: IngestOptions): Promise<IngestResult> {
  const { dir, retentionDays } = options
  const stored = (await readLedger(dir)).relayCursor
  let drained = await attempt(options, stored, false)
  let made = drained.events.map(rowOf)
  if (made.includes('payload')) {
    drained = await attempt(options, stored, true)
    made = drained.events.map(rowOf)
  }
  const rows = made.filter((row): row is LedgerRow => typeof row === 'object')
  return await updateLedger(dir, options.now(), retentionDays, (ledger) => {
    const wanted = rows.filter(
      (row) => row.conclusion !== 'skipped' && tracked(ledger, row.repository, row.branch),
    )
    if (drained.cursor !== undefined) ledger.relayCursor = drained.cursor
    return {
      events: drained.events.length,
      rowsAdded: addRows(ledger, wanted),
      gap: drained.gap,
      skipped: drained.events.length - rows.length,
    }
  })
}

async function attempt(options: IngestOptions, after: string | null, payload: boolean) {
  try {
    return await drain(options, after, payload)
  } catch (error) {
    throw new IngestError(`hook-harness: ${(error as Error).message}`, { cause: error })
  }
}
