import { afterEach, describe, expect, it } from 'vitest'
import { flakeVerdict } from '../src/flake/index.js'
import { cleanupScans, runs, scanned } from './helpers/flake.js'

afterEach(cleanupScans)

describe('flakeVerdict', () => {
  it('judges only the scanned repository, whatever else the ledger holds', async () => {
    const { scan, ledger } = await scanned({ main: runs(4, 10) })
    const others = ledger.rows.map((row) => ({ ...row, repository: 'o/other' }))
    const both = { ...ledger, rows: [...ledger.rows, ...others] }
    const now = new Date('2026-11-01T12:00:00Z')
    const from = { scan, ledger: both, now, retentionDays: 30, stateless: false }
    const job = { workflow: 'ci.yml', job: 'test', threshold: 3, exclude: [] }
    // A JavaScript caller can still pass one, and must not get a verdict for it.
    const asked = { ...job, repository: 'o/other' }
    expect(flakeVerdict(from, asked)).toMatchObject({ repository: 'o/r', closable: true })
    const unscanned = { ...from, scan: { ...scan, repository: 'o/unread' } }
    expect(flakeVerdict(unscanned, asked)).toMatchObject({ runsRead: 0, closable: false })
  })
})
