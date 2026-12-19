import { describe, expect, it } from 'vitest'
import { buildEntry, outcomeOf } from '../src/policylog/entry.js'
import { formatEntry } from '../src/policylog/format.js'
import { AT, checkOf, HEAD } from './helpers/policylog.js'

describe('policy log entry', () => {
  it('keeps the data the check holds, once for each rule and seat', () => {
    const entry = buildEntry(checkOf(), 'merge-stack', AT, false)
    expect(entry).toMatchObject({
      at: AT,
      source: 'merge-stack',
      pr: 'example-org/example-repo#7',
      head: HEAD,
      outcome: 'person',
      nextStep: { action: 'escalate', reason: 'a seat needs a person' },
      policyAction: 'escalate',
      blockers: [],
      authorOnlyWarnings: ['only the author'],
      uncoveredFiles: ['c.ts'],
      recorded: false,
      readiness: { action: 'wait', ready: false, summary: 'checks pending' },
    })
    expect(entry.rules).toEqual([
      { purpose: 'Source', sourceFile: 'approvals.yml', overrideIndex: 1, verdict: 'approves' },
      {
        purpose: 'Docs',
        sourceFile: 'approvals.yml',
        overrideIndex: null,
        verdict: 'blocks',
        stoppedAtOverride: 2,
        missingClassifiers: ['repo/size'],
      },
      {
        purpose: 'Infra',
        sourceFile: 'infra.yml',
        overrideIndex: null,
        missingClassifiers: ['repo/infra'],
      },
    ])
    expect(entry.seats).toEqual([
      { count: 1, from: ['humans'], filledBy: [], remaining: 1 },
      { count: 2, from: ['bots'], filledBy: ['bot-one'], remaining: 1 },
    ])
    expect(entry.clearedHits).toEqual([
      { key: 'k1', rule: 'r1', file: 'a.ts', line: 3, reason: 'safe' },
      { key: 'k2', rule: 'r2', file: 'b.ts' },
    ])
  })

  it('lists the changed files whose verdict is not approves, and leaves the field out when none', () => {
    const files = [
      { file: 'a.ts', verdict: 'approves', rules: [] },
      { file: 'b.ts', verdict: 'comments', rules: [] },
      { file: 'c.ts', verdict: null, rules: [] },
    ]
    expect(buildEntry(checkOf({ files }), 'policy-check', AT).unapprovedFiles).toEqual([
      'b.ts',
      'c.ts',
    ])
    const entry = buildEntry(checkOf({ files }), 'policy-check', AT)
    expect(formatEntry(entry)).toContain('\n  uncovered: c.ts\n  not approved: b.ts, c.ts\n')
    const approved = buildEntry(checkOf({ files: files.slice(0, 1) }), 'policy-check', AT)
    expect(approved).not.toHaveProperty('unapprovedFiles')
    expect(formatEntry(approved)).not.toContain('not approved')
  })

  it('clips a long classifier reason and keeps one without a reason as it is', () => {
    const { classifiers } = buildEntry(checkOf(), 'policy-check', AT)
    expect(classifiers['repo/size']!.reason).toBe(`${'x'.repeat(500)}...`)
    expect(classifiers['repo/plain']).toEqual({ status: 'complete', value: 'yes' })
  })

  it('clips a long next-step reason and blocker', () => {
    const long = 'y'.repeat(600)
    const entry = buildEntry(
      checkOf({ nextStep: { action: 'escalate', reason: long }, blockers: [long, 'short'] }),
      'policy-check',
      AT,
    )
    expect(entry.nextStep).toEqual({ action: 'escalate', reason: `${'y'.repeat(500)}...` })
    expect(entry.blockers).toEqual([`${'y'.repeat(500)}...`, 'short'])
    expect(
      buildEntry(checkOf({ nextStep: { action: 'merge' } }), 'policy-check', AT).nextStep,
    ).toEqual({
      action: 'merge',
    })
  })

  it('leaves out recorded and the readiness summary when there are none', () => {
    const entry = buildEntry(
      checkOf({ readiness: { ready: true, action: 'merge' }, files: [] }),
      'policy-check',
      AT,
    )
    expect(entry).not.toHaveProperty('recorded')
    expect(entry.readiness).toEqual({ ready: true, action: 'merge' })
    expect(entry.rules).toEqual([])
  })

  it('names the outcome of each next step', () => {
    const step = (nextStep: unknown, blockers: string[] = [], policyNextStep: unknown = nextStep) =>
      outcomeOf(checkOf({ nextStep, blockers, policyNextStep }))
    expect(step({ action: 'merge' })).toBe('merge')
    expect(step({ action: 'escalate', reason: 'r' })).toBe('person')
    expect(step({ action: 'escalate', reason: 'draft' }, ['draft'])).toBe('blocked')
    // A confirmed diff hit escalates a head the policy allowed, with no blocker listed.
    expect(step({ action: 'escalate', reason: 'hit' }, [], { action: 'merge' })).toBe('blocked')
    expect(step({ action: 'shepherd', reason: 'r' })).toBe('pending')
    expect(step({ action: 'request_review', depth: 'quick' })).toBe('pending')
    expect(step({ action: 'collect_classifiers', missing: [] })).toBe('pending')
    expect(step({ action: 'shadow', rules: [], reason: 'r' })).toBe('pending')
  })
})
