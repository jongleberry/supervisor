import { afterEach, describe, expect, it } from 'vitest'
import { addRows, emptyLedger, updateLedger, type LedgerRow } from '../src/ci/ledger.js'
import { scanRepository } from '../src/ci/scan.js'
import { discoverRetries } from '../src/flake/discover.js'
import { cleanupScans, fakeGh, runs, scanned } from './helpers/flake.js'

afterEach(cleanupScans)

const NOW = new Date('2026-11-02T00:00:00Z')
const GAP = '2026-10-30T00:00:00.000Z'

async function again(dir: string, hook?: () => Promise<void>) {
  const gh = fakeGh({ main: runs(20, 5000, 'success', 60_000) })
  let hooked = false
  return await scanRepository({
    dir,
    repository: 'o/r',
    run: async (command, args, options) => {
      if (!hooked && args.some((arg) => arg.includes('/runs'))) {
        hooked = true
        await hook?.()
      }
      return await gh.run(command, args, options)
    },
    now: NOW,
    retentionDays: 14,
    floor: 0,
  })
}

describe('a stored gap survives an uncapped scan', () => {
  it('treats a scan stored as truncated with no boundary as open from its cursor', async () => {
    const { dir } = await scanned({ main: runs(20, 5000, 'success', 60_000) })
    await updateLedger(dir, NOW, 14, (ledger) => {
      ledger.scans['o/r'] = {
        ...ledger.scans['o/r']!,
        truncated: true,
        incompleteBefore: undefined,
      }
    })
    const { scan, ledger } = await again(dir)
    expect(scan.truncated).toBe(true)
    expect(ledger.scans['o/r']!.incompleteBefore).toBe(ledger.scans['o/r']!.cursor)
  })

  it('keeps a gap another scan recorded while this one was running', async () => {
    const { dir } = await scanned({ main: runs(20, 5000, 'success', 60_000) })
    const { scan, ledger } = await again(dir, async () => {
      await updateLedger(dir, NOW, 14, (stored) => {
        stored.scans['o/r'] = { ...stored.scans['o/r']!, truncated: true, incompleteBefore: GAP }
      })
    })
    expect(scan.truncated).toBe(true)
    expect(ledger.scans['o/r']).toMatchObject({ truncated: true, incompleteBefore: GAP })
  })
})

function row(fields: Partial<LedgerRow>): LedgerRow {
  return {
    repository: 'o/r',
    workflow: 'CI',
    job: 'test',
    runId: 1,
    runAttempt: 1,
    headSha: 'a'.repeat(40),
    branch: 'main',
    conclusion: 'failure',
    completedAt: '2026-11-01T10:00:00Z',
    ...fields,
  }
}

describe('retry discovery lists occurrences newest first by their own time', () => {
  it('orders by the failed attempt, not by the retry that ended the run', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ runId: 1 }),
      row({ runId: 1, runAttempt: 2, conclusion: 'success', completedAt: '2026-11-01T13:00:00Z' }),
      row({ runId: 2, completedAt: '2026-11-01T08:00:00Z' }),
      row({ runId: 2, runAttempt: 2, conclusion: 'success', completedAt: '2026-11-01T14:00:00Z' }),
    ])
    const found = discoverRetries(ledger, { repository: 'o/r', workflow: 'ci.yml', exclude: [] })
    expect(found.jobs[0]!.passOnRetry.map((item) => item.runId)).toEqual([1, 2])
  })
})
