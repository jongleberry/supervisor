import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addRows,
  emptyLedger,
  ledgerPath,
  LedgerError,
  MAX_ROWS,
  prune,
  readLedger,
  seenAttempts,
  tracked,
  updateLedger,
  type LedgerRow,
} from '../src/ci/ledger.js'

const dirs: string[] = []
const NOW = new Date('2026-11-20T00:00:00Z')

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ci-ledger-test-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true })
})

function row(fields: Partial<LedgerRow> = {}): LedgerRow {
  return {
    repository: 'acme/widgets',
    workflow: 'CI',
    job: 'test',
    runId: 1,
    runAttempt: 1,
    headSha: 'a'.repeat(40),
    branch: 'main',
    conclusion: 'success',
    completedAt: '2026-11-19T00:00:00Z',
    ...fields,
  }
}

describe('ci ledger file', () => {
  it('starts empty when the file is absent', async () => {
    expect(await readLedger(await temp())).toEqual(emptyLedger())
  })

  it('rejects a file that is not a ledger, and a directory in its place', async () => {
    const dir = await temp()
    for (const body of [
      'not json',
      'null',
      '{"version":2,"rows":[],"scans":{}}',
      '{"version":1}',
    ]) {
      await writeFile(ledgerPath(dir), body)
      await expect(readLedger(dir)).rejects.toThrow(LedgerError)
    }
    await rm(ledgerPath(dir))
    await mkdir(ledgerPath(dir))
    await expect(readLedger(dir)).rejects.toThrow(/EISDIR/)
  })

  it('writes atomically under a lock, leaving only the ledger and its lock file name free', async () => {
    const dir = await temp()
    const added = await updateLedger(dir, NOW, 14, (ledger) => {
      ledger.relayCursor = 'abc'
      return addRows(ledger, [row()])
    })
    expect(added).toBe(1)
    expect(await readdir(dir)).toEqual(['ci-ledger.json'])
    expect(await readLedger(dir)).toMatchObject({ relayCursor: 'abc', rows: [row()] })
  })
})

describe('ci ledger rows', () => {
  it('dedupes on repository, run, attempt and job, so either source can write first', () => {
    const ledger = emptyLedger()
    expect(addRows(ledger, [row(), row({ conclusion: 'failure' }), row({ job: 'lint' })])).toBe(2)
    expect(
      addRows(ledger, [row(), row({ runAttempt: 2 }), row({ repository: 'acme/other' })]),
    ).toBe(2)
    expect(ledger.rows.find((item) => item.job === 'test')?.conclusion).toBe('success')
    expect(seenAttempts(ledger).size).toBe(3)
  })

  it('prunes rows older than the retention window', () => {
    const ledger = emptyLedger()
    addRows(ledger, [
      row({ runId: 1, completedAt: '2026-11-05T23:59:59Z' }),
      row({ runId: 2, completedAt: '2026-11-06T00:00:00Z' }),
    ])
    prune(ledger, NOW, 14)
    expect(ledger.rows.map((item) => item.runId)).toEqual([2])
  })

  it('keeps the file bounded to the newest MAX_ROWS rows', () => {
    const ledger = emptyLedger()
    const rows = Array.from({ length: MAX_ROWS + 5 }, (_, i) =>
      row({
        runId: i,
        completedAt: new Date(NOW.getTime() - (MAX_ROWS + 5 - i) * 1000).toISOString(),
      }),
    )
    addRows(ledger, rows)
    prune(ledger, NOW, 14)
    expect(ledger.rows).toHaveLength(MAX_ROWS)
    expect(ledger.rows[0]!.runId).toBe(5)
  })

  it('tracks the known default branch and the merge queue, else main or master', () => {
    const ledger = emptyLedger()
    expect(tracked(ledger, 'acme/widgets', 'main')).toBe(true)
    expect(tracked(ledger, 'acme/widgets', 'master')).toBe(true)
    expect(tracked(ledger, 'acme/widgets', 'feature')).toBe(false)
    expect(tracked(ledger, 'acme/widgets', 'gh-readonly-queue/main/pr-1-abc')).toBe(true)
    ledger.scans['acme/widgets'] = { cursor: '', branch: 'trunk', truncated: false, workflows: {} }
    expect(tracked(ledger, 'acme/widgets', 'trunk')).toBe(true)
    expect(tracked(ledger, 'acme/widgets', 'main')).toBe(false)
  })
})
