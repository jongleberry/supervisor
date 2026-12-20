import { NOT_OPEN_BLOCKER } from '../policy/facts.js'
import type { PullCheckResult } from '../policy/pull-check.js'
import type { ClassifierResult, FileEvaluation, NextStep } from '../policy/types.js'
import { dumps, type Json } from '../state/json.js'

/** Which command ran the check. */
export type LogSource = 'policy-check' | 'merge-record' | 'merge-stack'

/**
 * merge: the next step is merge. blocked: a blocker (a draft, a diff hit) forced it to a person.
 * closed: the pull request was already merged or closed when checked, so nothing was decided about
 * it; entries from before `closed` existed say `blocked` for these, and still read. person: the policy needs a person, such as an unmet seat a person can fill.
 * pending: nobody is needed yet (run pr-shepherd, request a review, collect classifiers) or only a
 * shadow rule would merge it. held: `merge-stack` stopped on an operational stack hold (queue state,
 * receipt), before or after its policy check, so the hold is not a policy decision, and
 * never evidence for tightening or loosening it.
 */
export type Outcome = 'merge' | 'person' | 'blocked' | 'closed' | 'pending' | 'held'
export const OUTCOMES: readonly Outcome[] = [
  'merge',
  'person',
  'blocked',
  'closed',
  'pending',
  'held',
]

const REASON_MAX = 500

export interface LogRule {
  purpose: string
  sourceFile: string
  /** The override that applied, counted from 0; null when the rule's own verdict stood. */
  overrideIndex: number | null
  /** What the rule asked of the Claude review: approves, comments or blocks. */
  verdict?: string
  /** The override a missing classifier result stopped the rule at, counted from 1. */
  stoppedAtOverride?: number
  /** The classifier results missing for that override or for the rule's own `if`. */
  missingClassifiers?: string[]
}

export interface LogEntry {
  at: string
  source: LogSource
  /** owner/repo#N */
  pr: string
  head: string
  outcome: Outcome
  /** Absent on a `held` entry: the policy never ran. */
  nextStep?: NextStep
  /** What the policy alone said, before pr-shepherd and the blockers. */
  policyAction?: NextStep['action']
  /** Why `merge-stack` held the layer, on a `held` entry only. */
  hold?: string
  rules: LogRule[]
  classifiers: Record<string, ClassifierResult>
  clearedHits: Array<{ key: string; rule: string; file: string; line?: number; reason?: string }>
  seats: Array<{ count: number; from: string[]; filledBy: string[]; remaining: number }>
  blockers: string[]
  authorOnlyWarnings: string[]
  uncoveredFiles: string[]
  /** Changed files whose verdict is not `approves`: uncovered, `comments` or `blocks`. Set when any. */
  unapprovedFiles?: string[]
  readiness: { action: string; ready: boolean; summary?: string }
  /** Set by merge-record and merge-stack: whether this head's merge record was written. */
  recorded?: boolean
}

export function outcomeOf(check: PullCheckResult): Outcome {
  const { action } = check.nextStep
  if (action === 'merge') return 'merge'
  if (check.blockers.includes(NOT_OPEN_BLOCKER)) return 'closed'
  // A blocker, or a diff hit a classifier confirmed (which escalates without a blocker), forced a
  // step the policy alone did not give.
  const forced = check.blockers.length > 0 || check.policyNextStep.action !== action
  if (action === 'escalate') return forced ? 'blocked' : 'person'
  return 'pending'
}

const clip = (text: string): string =>
  text.length > REASON_MAX ? `${text.slice(0, REASON_MAX)}...` : text

function rulesOf(files: FileEvaluation[]): LogRule[] {
  const rules = new Map<string, LogRule>()
  const add = (rule: LogRule): void => {
    rules.set(dumps(rule as unknown as Json), rule)
  }
  for (const file of files) {
    for (const { purpose, sourceFile, overrideIndex, stoppedAt, verdict } of file.rules) {
      add({
        purpose,
        sourceFile,
        overrideIndex,
        verdict: verdict.claude,
        ...(stoppedAt
          ? { stoppedAtOverride: stoppedAt.override, missingClassifiers: stoppedAt.missing }
          : {}),
      })
    }
    for (const { purpose, sourceFile, missing } of file.ifNotRead ?? []) {
      add({ purpose, sourceFile, overrideIndex: null, missingClassifiers: missing })
    }
  }
  return [...rules.values()]
}

function classifiersOf(results: Record<string, ClassifierResult>): LogEntry['classifiers'] {
  const kept: LogEntry['classifiers'] = {}
  for (const [name, result] of Object.entries(results)) {
    kept[name] = { ...result, ...(result.reason ? { reason: clip(result.reason) } : {}) }
  }
  return kept
}

/** The entry for one check of one pull request at one head; no more than the check itself holds. */
export function buildEntry(
  check: PullCheckResult,
  source: LogSource,
  at: string,
  recorded?: boolean,
): LogEntry {
  const seats = new Map<string, LogEntry['seats'][number]>()
  for (const { count, from, filledBy, remaining } of check.seats) {
    seats.set(dumps([count, from]), { count, from, filledBy, remaining })
  }
  const { readiness } = check
  const unapproved = check.files.filter((f) => f.verdict !== 'approves').map((f) => f.file)
  const nextStep =
    'reason' in check.nextStep && check.nextStep.reason
      ? { ...check.nextStep, reason: clip(check.nextStep.reason) }
      : check.nextStep
  return {
    at,
    source,
    pr: `${check.pull.repository}#${check.pull.number}`,
    head: check.pull.head,
    outcome: outcomeOf(check),
    nextStep,
    policyAction: check.policyNextStep.action,
    rules: rulesOf(check.files),
    classifiers: classifiersOf(check.classifiers),
    clearedHits: check.clearedHits.map(({ key, rule, file, line, reason }) => ({
      key,
      rule,
      file,
      ...(line === undefined ? {} : { line }),
      ...(reason ? { reason: clip(reason) } : {}),
    })),
    seats: [...seats.values()],
    blockers: check.blockers.map(clip),
    authorOnlyWarnings: check.authorOnlyWarnings,
    uncoveredFiles: check.uncoveredFiles,
    ...(unapproved.length > 0 ? { unapprovedFiles: unapproved } : {}),
    readiness: {
      action: readiness.action,
      ready: readiness.ready,
      ...(readiness.summary ? { summary: clip(readiness.summary) } : {}),
    },
    ...(recorded === undefined ? {} : { recorded }),
  }
}

/**
 * The entry for a layer `merge-stack` held before or after its check, so it never got a check: the
 * layer, its head and the hold that stopped the operation. Nothing was recorded for it.
 */
export function buildHoldEntry(pr: string, head: string, at: string, reason: string): LogEntry {
  const why = clip(reason)
  return {
    at,
    source: 'merge-stack',
    pr,
    head,
    outcome: 'held',
    hold: why,
    rules: [],
    classifiers: {},
    clearedHits: [],
    seats: [],
    blockers: [],
    authorOnlyWarnings: [],
    uncoveredFiles: [],
    readiness: { action: 'hold', ready: false, summary: why },
    recorded: false,
  }
}
