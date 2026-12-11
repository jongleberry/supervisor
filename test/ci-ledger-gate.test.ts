import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { emptyLedger, ledgerPath, ledgerGate, readLedger, updateLedger } from '../src/ci/ledger.js'
import { runCli } from '../src/cli/run.js'
import { flakeIo, runs } from './helpers/flake.js'
import { cleanupLoops } from './helpers/loop.js'

afterEach(cleanupLoops)

const BASE = ['flake', 'status', 'o/r', '--workflow', 'ci.yml', '--job', 'test', '--json']
const NOW = new Date('2026-11-02T00:00:00Z')
const DAY = 86_400_000

/** What v0.5.26 left behind after it cleared a gap: no boundary, not truncated, no failure row. */
const OLD_LEDGER = {
  version: 1,
  relayCursor: null,
  scans: {
    'o/r': {
      cursor: '2026-10-31T00:00:00.000Z',
      branch: 'main',
      truncated: false,
      workflows: {},
      scannedAttempts: [],
    },
  },
  rows: [],
}

async function upgraded() {
  const t = await flakeIo({ main: runs(25, 5000) })
  await mkdir(t.loop.stateDir, { recursive: true })
  await writeFile(ledgerPath(t.loop.stateDir), JSON.stringify(OLD_LEDGER))
  return t
}

describe('a ledger saved before the gap marker existed', () => {
  it('does not report closable after the upgrade, though the greens meet the threshold', async () => {
    const t = await upgraded()
    expect(await runCli(BASE, t.io)).toBe(0)
    const status = JSON.parse(t.stdout())
    expect(status.greenRunsSince).toBeGreaterThanOrEqual(20)
    expect(status).toMatchObject({ closable: false })
    expect(status.incomplete).toContain('predates the gap marker')
  })

  it('is rewritten as version 2, which an older scanner refuses to read', async () => {
    const t = await upgraded()
    await runCli(BASE, t.io)
    const saved = JSON.parse(await readFile(ledgerPath(t.loop.stateDir), 'utf8'))
    // v0.5.26 throws on any version but 1, so it cannot clear a gap in this file.
    expect(saved.version).toBe(2)
    expect(saved.legacy).toBeUndefined()
    expect(saved.upgradedAt).toBe(NOW.toISOString())
  })

  it('stays gated across scans until the gap window has passed', async () => {
    const t = await upgraded()
    await runCli(BASE, t.io)
    const dir = t.loop.stateDir
    const gated = await readLedger(dir)
    expect(ledgerGate(gated, new Date(NOW.getTime() + 78 * DAY), 14)).toContain('until 2027-01-20')
    expect(ledgerGate(gated, new Date(NOW.getTime() + 80 * DAY), 14)).toBeNull()
    // A longer retention than at the upgrade stretches the gate.
    expect(ledgerGate(gated, new Date(NOW.getTime() + 80 * DAY), 30)).toContain('until 2027-02-')
    // An ingest-style write does not move the gate.
    await updateLedger(dir, NOW, 14, () => undefined)
    expect((await readLedger(dir)).upgradedAt).toBe(gated.upgradedAt)
  })

  it('is gated until its first write, and a new ledger is not gated', () => {
    const legacy = { ...emptyLedger(), legacy: true }
    expect(ledgerGate(legacy, NOW, 14)).toContain('one gap window after its first scan')
    expect(ledgerGate(emptyLedger(), NOW, 14)).toBeNull()
  })
})
