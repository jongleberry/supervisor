import { describe, expect, it } from 'vitest'
import {
  checkChanged,
  checkNew,
  formatVerdicts,
  parseRun,
  type CaseRecord,
} from '../scripts/eval-gate/gate.js'
import { arm, attempt, grader, loadedGrader, run } from './helpers/eval-gate.js'

const rec = (change?: [number, number], baseline?: [number, number]): CaseRecord => ({
  ...(change && { change: { passed: change[0], attempts: change[1] } }),
  ...(baseline && { baseline: { passed: baseline[0], attempts: baseline[1] } }),
})

describe('parseRun', () => {
  it('scores arms, skipping unscored graders and attempts with an error', () => {
    const loaded = { ...attempt(true), graders: [loadedGrader(false), grader(true)] }
    const onlyLoading = { ...attempt(true), graders: [loadedGrader(true)] }
    const errored = { ...attempt(true), error: 'failed to start' }
    const records = parseRun(
      run({
        c: {
          with: [loaded, attempt(true, false), onlyLoading, errored, {}, 'x'],
          without: arm(1, 2),
        },
      }),
    )
    expect(records.get('c')).toEqual({
      change: { passed: 1, attempts: 2 },
      baseline: { passed: 1, attempts: 2 },
    })
  })

  it('skips malformed cases and arms, and matches arm names exactly', () => {
    const records = parseRun({
      schemaVersion: 1,
      cases: [
        null,
        { name: 1, arms: {} },
        { name: 'a' },
        { name: 'b', arms: { with: 'x', 'with-plugin': arm(1, 1), without2: arm(1, 1) } },
        { name: 'c', arms: { with: [], without: [] } },
      ],
    })
    expect([...records]).toEqual([
      ['b', {}],
      ['c', {}],
    ])
    expect(parseRun({ schemaVersion: 1 }).size).toBe(0)
  })

  it.each([[{ schemaVersion: 2 }], [{}], [[]], [null]])('refuses %j', (value) => {
    expect(() => parseRun(value)).toThrow(/schemaVersion must be 1/)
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
