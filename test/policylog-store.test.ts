import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildEntry } from '../src/policylog/entry.js'
import {
  appendEntry,
  configuredStateDir,
  logCheck,
  holdsPath,
  logHold,
  logPath,
  MAX_ENTRIES,
  readAllEntries,
  readEntries,
  warnOnStderr,
} from '../src/policylog/store.js'
import { AT, checkOf } from './helpers/policylog.js'

describe('policy log file', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'supervisor-policylog-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('appends one JSON line for each entry, oldest first', async () => {
    await appendEntry(dir, buildEntry(checkOf(), 'policy-check', '2026-01-01T00:00:00Z'))
    await appendEntry(dir, buildEntry(checkOf(), 'merge-record', '2026-01-02T00:00:00Z', true))
    const lines = (await readFile(logPath(dir), 'utf8')).split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[2]).toBe('')
    expect((await readEntries(dir)).map((entry) => entry.source)).toEqual([
      'policy-check',
      'merge-record',
    ])
  })

  it('keeps concurrent appends', async () => {
    const entry = buildEntry(checkOf(), 'policy-check', AT)
    await Promise.all(Array.from({ length: 12 }, () => appendEntry(dir, entry)))
    expect(await readEntries(dir)).toHaveLength(12)
  })

  it('trims to the newest entries past the cap', async () => {
    const old = (n: number) => JSON.stringify({ at: AT, pr: `example-org/example-repo#${n}` })
    const lines = Array.from({ length: MAX_ENTRIES }, (_, n) => old(n))
    await writeFile(logPath(dir), `${lines.join('\n')}\n`)
    await appendEntry(dir, buildEntry(checkOf(), 'policy-check', AT))
    const kept = await readEntries(dir)
    expect(kept).toHaveLength(MAX_ENTRIES)
    expect(kept[0]!.pr).toBe('example-org/example-repo#1')
    expect(kept.at(-1)!.pr).toBe('example-org/example-repo#7')
  })

  it('reads nothing from a missing file, and skips a line that is not an entry', async () => {
    expect(await readEntries(dir)).toEqual([])
    await writeFile(logPath(dir), `{"pr":"a/b#1"}\n{torn\n5\nnull\n\n{"pr":"a/b#2"}\n`)
    expect((await readEntries(dir)).map((entry) => entry.pr)).toEqual(['a/b#1', 'a/b#2'])
  })

  it('fails a read that is not a missing file', async () => {
    await mkdir(logPath(dir))
    await expect(readEntries(dir)).rejects.toMatchObject({ code: 'EISDIR' })
  })

  it('warns instead of throwing when it cannot write', async () => {
    await mkdir(logPath(dir))
    const warn = vi.fn()
    await logCheck(dir, checkOf(), 'policy-check', AT, warn)
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]![0]).toMatch(/^supervisor: policy log not written to .*\n$/)
  })

  it('warns instead of throwing when it cannot write a hold', async () => {
    await mkdir(holdsPath(dir))
    const warn = vi.fn()
    await logHold(dir, 'example-org/example-repo#8', 'abc', AT, 'held', warn)
    expect(warn.mock.calls[0]![0]).toMatch(/^supervisor: policy log not written to .*\n$/)
  })

  it('keeps holds in their own file and reads both files oldest first', async () => {
    const warn = vi.fn()
    await logCheck(dir, checkOf(), 'merge-stack', '2026-01-02T00:00:02Z', warn)
    await logHold(dir, 'example-org/example-repo#8', 'abc', '2026-01-02T00:00:01Z', 'held', warn)
    await logHold(dir, 'example-org/example-repo#9', 'abd', '2026-01-02T00:00:02Z', 'held', warn)
    expect(await readEntries(dir)).toHaveLength(1)
    const all = await readAllEntries(dir)
    expect(all.map((e) => e.at)).toEqual([
      '2026-01-02T00:00:01Z',
      '2026-01-02T00:00:02Z',
      '2026-01-02T00:00:02Z',
    ])
    expect(all.map((e) => e.outcome === 'held')).toEqual([true, false, true])
    expect(warn).not.toHaveBeenCalled()
  })

  it('writes through logCheck when it can', async () => {
    const warn = vi.fn()
    await logCheck(dir, checkOf(), 'merge-record', AT, warn, true)
    expect(warn).not.toHaveBeenCalled()
    expect(await readEntries(dir)).toMatchObject([{ source: 'merge-record', recorded: true }])
  })

  it('warns on stderr', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    warnOnStderr('careful\n')
    expect(write).toHaveBeenCalledWith('careful\n')
    write.mockRestore()
  })

  it('reads the state directory from the config, or none', async () => {
    const config = join(dir, 'config.json')
    const env = { SUPERVISOR_CONFIG: config }
    expect(await configuredStateDir(env, dir)).toBeUndefined()
    const example = JSON.parse(
      await readFile(new URL('../examples/config.example.json', import.meta.url), 'utf8'),
    )
    await writeFile(config, JSON.stringify({ ...example, stateDir: join(dir, 'state') }))
    expect(await configuredStateDir(env, dir)).toBe(join(dir, 'state'))
  })
})
