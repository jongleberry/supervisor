import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main, parseArgs } from '../scripts/eval-gate/main.js'
import { arm, run } from './helpers/eval-gate.js'

describe('parseArgs', () => {
  it('accepts the documented flags', () => {
    expect(parseArgs(['--after', 'a', '--before', 'b', '--changed', 'x', '--new', 'y'])).toEqual({
      after: 'a',
      before: 'b',
      changed: ['x'],
      added: ['y'],
    })
  })

  it('ignores the leading `--` that pnpm forwards from `pnpm run eval:gate -- ...`', () => {
    expect(parseArgs(['--', '--after', 'a', '--new', 'y'])).toEqual({
      after: 'a',
      changed: [],
      added: ['y'],
    })
  })

  it.each([
    [[]],
    [['--after']],
    [['--bogus', 'x']],
    [['--after', 'a']],
    [['--changed', 'x']],
    [['--after', 'a', '--changed', 'x']],
  ])('rejects %j', (args) => {
    expect(parseArgs(args)).toBeUndefined()
  })
})

describe('main', () => {
  async function runMain(before: unknown, after: unknown, extra: string[], lead: string[] = []) {
    const dir = await mkdtemp(join(tmpdir(), 'eval-gate-'))
    await writeFile(join(dir, 'before.json'), JSON.stringify(before))
    await writeFile(join(dir, 'after.json'), JSON.stringify(after))
    let out = ''
    const code = await main(
      [...lead, '--before', join(dir, 'before.json'), '--after', join(dir, 'after.json'), ...extra],
      (t) => (out += t),
    )
    return { code, out }
  }

  it('exits 0 when every case passes', async () => {
    const before = run({ old: { with: arm(1, 2) } })
    const after = run({ old: { with: arm(2, 2) }, fresh: { with: arm(2, 2), without: arm(2, 2) } })
    const { code, out } = await runMain(before, after, ['--changed', 'old', '--new', 'fresh'])
    expect(code).toBe(0)
    expect(out).toContain('Gate passed')
  })

  it('exits 1 on a failing or missing case', async () => {
    const same = run({ old: { with: arm(1, 2) } })
    const { code, out } = await runMain(same, same, ['--changed', 'old', '--new', 'absent'])
    expect(code).toBe(1)
    expect(out).toContain('FAIL changed old')
    expect(out).toContain('missing record')
  })

  it('runs the documented `pnpm run eval:gate -- ...` form and reaches the gate', async () => {
    const same = run({ old: { with: arm(1, 2) } })
    const { code, out } = await runMain(same, same, ['--changed', 'old'], ['--'])
    expect(out).toContain('FAIL changed old')
    expect(out).not.toContain('Usage')
    expect(code).toBe(1)
  })

  it('exits 2 with a clear error on an unsupported schemaVersion', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'eval-gate-'))
    await writeFile(join(dir, 'a.json'), JSON.stringify({ schemaVersion: 2, cases: [] }))
    let out = ''
    expect(await main(['--after', join(dir, 'a.json'), '--new', 'n'], (t) => (out += t))).toBe(2)
    expect(out).toContain('schemaVersion must be 1, found 2')
  })

  it('exits 2 when a result file cannot be read', async () => {
    let out = ''
    expect(await main(['--after', '/nonexistent/run.json', '--new', 'n'], (t) => (out += t))).toBe(
      2,
    )
    expect(out).toContain('ENOENT')
  })

  it('prints usage and exits 2 without cases, and runs --new without --before', async () => {
    let out = ''
    expect(await main([], (t) => (out += t))).toBe(2)
    expect(out).toContain('Usage')
    const dir = await mkdtemp(join(tmpdir(), 'eval-gate-'))
    await writeFile(
      join(dir, 'a.json'),
      JSON.stringify(run({ n: { with: arm(1, 1), without: arm(0, 1) } })),
    )
    expect(await main(['--after', join(dir, 'a.json'), '--new', 'n'], () => {})).toBe(0)
  })
})
