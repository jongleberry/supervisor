import { afterEach, describe, expect, it } from 'vitest'
import { emptyLedger, MAX_ROWS, prune, type LedgerRow } from '../src/ci/ledger.js'
import { failuresInPeriod, ledgerGaps } from '../src/ci/miss-rate.js'
import type { ScanResult } from '../src/ci/scan.js'
import { runCli } from '../src/cli/run.js'
import { flakeIo, type FakeRun } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'
import { ARGV, CLEARED, many, report, withIssues, type FakeIssue } from './helpers/miss-rate.js'

afterEach(cleanupLoops)

describe('supervisor ci miss-rate coverage', () => {
  it('says in plain text that the cursor stays pending, with each gap', async () => {
    const t = await flakeIo({ main: CLEARED, remaining: 5 })
    expect(await runCli(ARGV.slice(0, -1), withIssues(t.io, []).io)).toBe(0)
    expect(t.stdout()).toContain(
      '(UTC days): NOT covered; keep the cursor pending\ngap: the CI scan was held',
    )
  })

  it('is not covered when the period starts before the ledger keeps runs', async () => {
    const argv = [
      'ci',
      'miss-rate',
      'o/r',
      '--start',
      '2026-10-10',
      '--end',
      '2026-10-16',
      '--json',
    ]
    const { out } = await report(CLEARED, [], { argv })
    expect(out.covered).toBe(false)
    expect(out.uncoverable).toBe(true)
    expect(out.permanentGaps).toEqual(out.gaps)
    const t = await flakeIo({ main: CLEARED, remaining: 5 })
    expect(await runCli(argv.slice(0, -1), withIssues(t.io, []).io)).toBe(0)
    expect(t.stdout()).toContain('NOT covered (uncoverable)\ngap: the CI scan was held')
    expect(t.stdout()).toContain(`permanent gap: ${out.gaps[0]}`)
    expect(out.gaps).toEqual(['the CI ledger keeps 14 days and the period starts before them'])
  })

  it('is not covered when the scan was held, ran out of job reads, or hit its page cap', async () => {
    const held = await report(CLEARED, [], { remaining: 5 })
    expect(held.out.uncoverable).toBe(false)
    expect(held.out.covered).toBe(false)
    expect(held.out.gaps[0]).toContain('the CI scan was held (5 core calls remain, under 1000)')
    expect(held.t.stderr()).toContain('scan held')

    const many: FakeRun[] = Array.from({ length: 101 }, (_, i) => ({
      id: 1000 + i,
      at: '2026-10-30T10:00:00Z',
      job: 'failure',
    }))
    const deferred = await report(many, [])
    expect(deferred.out.gaps).toContain(
      'the CI scan stopped at its job-read budget; unread runs remain',
    )

    const busy: FakeRun[] = Array.from({ length: 1100 }, (_, i) => ({
      id: 5000 + i,
      at: '2026-10-30T10:00:00Z',
      job: 'success',
    }))
    const capped = await report(busy, [])
    expect(capped.out.gaps).toContain('older runs exist beyond the CI scan page cap')
  })

  it('is not covered when a search or comment read hits its cap', async () => {
    const issue = (number: number): FakeIssue => ({ number, created: '2026-10-27T00:00:00Z' })

    const search = await report([], many(200, issue))
    expect(search.out.gaps).toEqual(['more coordinating issues were updated than one read lists'])
    expect(search.wrapped.searches).toHaveLength(2)

    const comments = Array.from({ length: 100 }, () => ({
      created: '2026-10-27T00:00:00Z',
      body: 'hi',
    }))
    const long = await report([], [{ ...issue(9), comments }])
    expect(long.out.gaps).toEqual(['issue #9 has more comments than one read lists'])
  })

  it('stops a search that ends on a partial page', async () => {
    const issue = (number: number): FakeIssue => ({ number, created: '2026-10-27T00:00:00Z' })

    const { out, wrapped } = await report([], many(101, issue))
    expect(out.covered).toBe(true)
    expect(wrapped.searches).toHaveLength(2)
  })

  it('rejects a bad period, a floor, and the flags on other subcommands', async () => {
    const bad = [
      ['ci', 'miss-rate', 'o/r'],
      ['ci', 'miss-rate', 'o/r', '--start', '2026-02-30', '--end', '2026-03-01'],
      ['ci', 'miss-rate', 'o/r', '--start', '2026-03-02', '--end', '2026-03-01'],
      ['ci', 'miss-rate', 'o/r', '--start', '2026-03-01', '--end', '2026-03-02', '--floor', '5'],
      ['ci', 'scan', 'o/r', '--start', '2026-03-01'],
      ['ci', 'ingest', '--end', '2026-03-01'],
    ]
    for (const argv of bad) {
      const t = await flakeIo({ main: [] })
      expect(await runCli(argv, t.io)).toBe(2)
      expect(t.stderr()).toContain('supervisor ci')
    }
  })
})

describe('failuresInPeriod', () => {
  it('counts a job once when the ledger holds the repository under two spellings', () => {
    const base = { runId: 9, runAttempt: 1, job: 'a', conclusion: 'failure', branch: 'main' }
    const ledger = emptyLedger()
    ledger.rows = ['Owner/Repo', 'owner/repo'].map(
      (repository) => ({ ...base, repository, completedAt: '2026-10-27T00:00:00Z' }) as LedgerRow,
    )
    const found = failuresInPeriod(
      ledger,
      'owner/repo',
      '2026-10-26T00:00:00Z',
      '2026-11-02T00:00:00Z',
    )
    expect(found).toHaveLength(1)
  })
})

describe('ledgerGaps', () => {
  const scan = { repository: 'o/r', held: false, deferred: false, truncated: false } as ScanResult
  const now = new Date('2026-11-02T00:00:00Z')

  it('reports runs the row cap evicted once the period reaches them, however few rows remain', () => {
    const ledger = {
      ...emptyLedger(),
      evictedThrough: { 'o/r': '2026-10-27T00:00:00Z', 'x/y': '2026-11-01T00:00:00Z' },
    }
    expect(ledgerGaps(ledger, scan, '2026-10-27T00:00:00Z', now, 14).permanentGaps).toEqual([
      'the CI ledger dropped runs up to 2026-10-27T00:00:00Z to stay within its row cap',
    ])
    // Another repository's eviction, and one before the period, are no gap here.
    expect(ledgerGaps(ledger, scan, '2026-10-28T00:00:00Z', now, 14).permanentGaps).toEqual([])
  })

  it('matches the evicted repository whatever the capitalization', () => {
    const ledger = { ...emptyLedger(), evictedThrough: { 'owner/repo': '2026-10-27T00:00:00Z' } }
    const mixed = { ...scan, repository: 'Owner/Repo' } as ScanResult
    expect(ledgerGaps(ledger, mixed, '2026-10-26T00:00:00Z', now, 14).permanentGaps).toHaveLength(1)
  })

  it('records the newest evicted run when prune drops the oldest runs over the cap', () => {
    const row = (runId: number, completedAt: string) =>
      ({ repository: 'O/R', runId, runAttempt: 1, job: 'a', completedAt }) as LedgerRow
    const ledger = emptyLedger()
    ledger.rows = [
      row(1, '2026-10-30T00:00:00Z'),
      ...Array.from({ length: MAX_ROWS - 1 }, (_, i) => ({
        ...row(2, '2026-10-31T00:00:00Z'),
        job: `j${i}`,
      })),
      row(3, '2026-11-01T00:00:00Z'),
    ]
    prune(ledger, now, 14)
    expect(ledger.evictedThrough).toEqual({ 'o/r': '2026-10-30T00:00:00Z' })
    ledger.rows = [row(1, '2026-10-29T00:00:00Z'), ...ledger.rows.slice(0, MAX_ROWS)]
    prune(ledger, now, 14)
    expect(ledger.evictedThrough).toEqual({ 'o/r': '2026-10-30T00:00:00Z' }) // an older eviction never moves it back
  })
})

describe('supervisor ci miss-rate trust and search', () => {
  it('is not covered when GitHub marks the issue search incomplete', async () => {
    const t = await flakeIo({ main: CLEARED })
    expect(await runCli(ARGV, withIssues(t.io, [], true).io)).toBe(0)
    expect(JSON.parse(t.stdout()).gaps).toEqual(['GitHub marked an issue search incomplete'])
  })

  it('ignores verdicts from outside commenters and authors', async () => {
    const issue: FakeIssue = {
      number: 1,
      created: '2026-10-27T00:00:00Z',
      body: 'Test-plan verdict: unknown',
      assoc: 'NONE',
      comments: [
        { created: '2026-10-27T01:00:00Z', body: 'Test-plan verdict: missed', assoc: 'NONE' },
        {
          created: '2026-10-27T02:00:00Z',
          body: 'Test-plan verdict: not missed',
          assoc: 'COLLABORATOR',
        },
      ],
    }
    const { out } = await report([], [issue])
    expect(out.verdicts.issues).toEqual([{ number: 1, verdict: 'not missed' }])
  })
})
