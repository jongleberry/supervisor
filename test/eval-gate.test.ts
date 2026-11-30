import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkChanged,
  checkNew,
  formatVerdicts,
  parseRun,
  type CaseRecord,
} from '../scripts/eval-gate/gate.js'
import { main, parseArgs } from '../scripts/eval-gate/main.js'

const attempt = (...passes: boolean[]) => ({
  graders: passes.map((passed, i) => ({ name: `g${i}`, passed })),
})
const arm = (passed: number, total: number) =>
  Array.from({ length: total }, (_, i) => attempt(i < passed))
const run = (cases: Record<string, Record<string, unknown>>) => ({
  cases: Object.entries(cases).map(([name, arms]) => ({ name, arms })),
})
const rec = (change?: [number, number], baseline?: [number, number]): CaseRecord => ({
  ...(change && { change: { passed: change[0], attempts: change[1] } }),
  ...(baseline && { baseline: { passed: baseline[0], attempts: baseline[1] } }),
})

describe('parseRun', () => {
  it('scores arms and ignores the skill-loaded grader', () => {
    const loaded = {
      graders: [
        { name: 'skill-loaded', passed: false },
        { name: 'a', passed: true },
      ],
    }
    const onlyLoading = { graders: [{ name: 'skill-loaded', passed: true }] }
    const records = parseRun(
      run({
        c: { with: [loaded, attempt(true, false), onlyLoading, {}, 'x'], without: arm(1, 2) },
      }),
    )
    expect(records.get('c')).toEqual({
      change: { passed: 1, attempts: 2 },
      baseline: { passed: 1, attempts: 2 },
    })
  })

  it('skips malformed input, unscored arms, and unknown arm names', () => {
    const records = parseRun({
      cases: [
        null,
        { name: 1, arms: {} },
        { name: 'a' },
        { name: 'b', arms: { with: 'x', other: arm(1, 1), empty: [] } },
      ],
    })
    expect([...records]).toEqual([['b', {}]])
    expect(parseRun([]).size).toBe(0)
    expect(parseRun({ cases: 'x' }).size).toBe(0)
  })
})

describe('checkChanged', () => {
  it.each([
    ['better', [2, 3], true],
    ['equal', [1, 3], false],
    ['worse', [0, 3], false],
    ['better on a different attempt count', [2, 2], true],
  ] as const)('an existing case that is %s', (_label, after, pass) => {
    const verdict = checkChanged('c', rec([1, 3]), rec(after as [number, number]))
    expect(verdict.pass).toBe(pass)
    expect(verdict.kind).toBe('changed')
  })

  it('compares fractions, so 2 of 2 beats 1 of 2 and 1 of 3 does not beat 2 of 6', () => {
    expect(checkChanged('c', rec([1, 2]), rec([2, 2])).pass).toBe(true)
    expect(checkChanged('c', rec([2, 6]), rec([1, 3])).pass).toBe(false)
  })

  it('fails on a missing record before or after', () => {
    expect(checkChanged('c', undefined, rec([2, 2])).detail).toContain('before run')
    expect(checkChanged('c', rec(undefined, [1, 1]), rec([2, 2])).pass).toBe(false)
    expect(checkChanged('c', rec([1, 2]), undefined).detail).toContain('after run')
  })
})

describe('checkNew', () => {
  it.each([
    ['equal', [2, 2], [2, 2], true],
    ['better', [2, 2], [1, 2], true],
    ['worse', [1, 2], [2, 2], false],
  ] as const)('a new case that is %s', (_label, change, baseline, pass) => {
    const verdict = checkNew('c', rec(change as [number, number], baseline as [number, number]))
    expect(verdict.pass).toBe(pass)
    expect(verdict.kind).toBe('new')
  })

  it('fails on a missing record', () => {
    expect(checkNew('c', undefined).detail).toContain('with-change')
    expect(checkNew('c', rec(undefined, [1, 1])).pass).toBe(false)
    expect(checkNew('c', rec([1, 1])).detail).toContain('without-change')
  })
})

describe('formatVerdicts', () => {
  it('reports each case and a total', () => {
    expect(formatVerdicts([checkNew('a', rec([1, 1], [1, 1]))])).toContain('Gate passed')
    const text = formatVerdicts([checkNew('a', rec([1, 1], [1, 1])), checkNew('b', undefined)])
    expect(text).toContain('pass new a')
    expect(text).toContain('FAIL new b')
    expect(text).toContain('Gate failed: 1 case(s)')
  })
})

describe('parseArgs', () => {
  it('accepts the documented flags', () => {
    expect(parseArgs(['--after', 'a', '--before', 'b', '--changed', 'x', '--new', 'y'])).toEqual({
      after: 'a',
      before: 'b',
      changed: ['x'],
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
  async function runMain(before: unknown, after: unknown, extra: string[]) {
    const dir = await mkdtemp(join(tmpdir(), 'eval-gate-'))
    await writeFile(join(dir, 'before.json'), JSON.stringify(before))
    await writeFile(join(dir, 'after.json'), JSON.stringify(after))
    let out = ''
    const code = await main(
      ['--before', join(dir, 'before.json'), '--after', join(dir, 'after.json'), ...extra],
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
