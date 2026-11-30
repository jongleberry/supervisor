/** Score of one arm of one case: attempts that passed out of attempts that were graded. */
export type Score = { passed: number; attempts: number }

/** What a recorded run holds for one case. A missing arm is `undefined`. */
export type CaseRecord = { change?: Score; baseline?: Score }

export type Verdict = { name: string; kind: 'changed' | 'new'; pass: boolean; detail: string }

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The `schemaVersion` of `claude plugin eval --json` this reads (checked against 2.1.332). */
export const SCHEMA_VERSION = 1

/**
 * An attempt passes when it has a graded outcome and every scored grader passed. An attempt with a
 * non-null `error` is not counted, nor is a grader with `scored: false` (the skill-loaded indicator
 * is `withOnly: true, scored: false`).
 */
function attemptPassed(attempt: unknown): boolean | undefined {
  if (!isObject(attempt) || (attempt.error ?? null) !== null) return undefined
  if (!Array.isArray(attempt.graders)) return undefined
  const graders = attempt.graders.filter(isObject).filter((g) => g.scored !== false)
  if (graders.length === 0) return undefined
  return graders.every((g) => g.passed === true)
}

function scoreArm(attempts: unknown): Score | undefined {
  if (!Array.isArray(attempts)) return undefined
  const results = attempts.map(attemptPassed).filter((r) => r !== undefined)
  if (results.length === 0) return undefined
  return { passed: results.filter(Boolean).length, attempts: results.length }
}

/**
 * Reads a `claude plugin eval --json` run (`schemaVersion` 1): `cases[].name` and `cases[].arms`,
 * an object keyed exactly `with` and `without` (the latter only when ablation is on). Unknown
 * fields are ignored; any other schema version throws.
 */
export function parseRun(run: unknown): Map<string, CaseRecord> {
  if (!isObject(run) || run.schemaVersion !== SCHEMA_VERSION) {
    const found = isObject(run) ? JSON.stringify(run.schemaVersion) : typeof run
    throw new Error(
      `Unsupported eval result: schemaVersion must be ${SCHEMA_VERSION}, found ${found}`,
    )
  }
  const records = new Map<string, CaseRecord>()
  const cases = Array.isArray(run.cases) ? run.cases : []
  for (const entry of cases) {
    if (!isObject(entry) || typeof entry.name !== 'string' || !isObject(entry.arms)) continue
    const change = scoreArm(entry.arms.with)
    const baseline = scoreArm(entry.arms.without)
    records.set(entry.name, { ...(change && { change }), ...(baseline && { baseline }) })
  }
  return records
}

/** Compares two scores as fractions, so runs with different attempt counts compare fairly. */
const compare = (a: Score, b: Score): number => a.passed * b.attempts - b.passed * a.attempts

const show = (s: Score) => `${s.passed} of ${s.attempts}`

/** An existing case passes when the change arm now scores better than it did before the change. */
export function checkChanged(name: string, before?: CaseRecord, after?: CaseRecord): Verdict {
  const fail = (detail: string): Verdict => ({ name, kind: 'changed', pass: false, detail })
  if (!before?.change) return fail('missing record: no scored with-change arm in the before run')
  if (!after?.change) return fail('missing record: no scored with-change arm in the after run')
  const better = compare(after.change, before.change) > 0
  const detail = `before ${show(before.change)}, after ${show(after.change)}`
  return { name, kind: 'changed', pass: better, detail: `${detail}; must be better` }
}

/** A new case passes when the arm with the change scores equal to or better than the arm without. */
export function checkNew(name: string, after?: CaseRecord): Verdict {
  const fail = (detail: string): Verdict => ({ name, kind: 'new', pass: false, detail })
  if (!after?.change) return fail('missing record: no scored with-change arm in the run')
  if (!after.baseline) return fail('missing record: no scored without-change arm in the run')
  const ok = compare(after.change, after.baseline) >= 0
  const detail = `with ${show(after.change)}, without ${show(after.baseline)}`
  return { name, kind: 'new', pass: ok, detail: `${detail}; must be equal or better` }
}

export function formatVerdicts(verdicts: readonly Verdict[]): string {
  const lines = verdicts.map((v) => `${v.pass ? 'pass' : 'FAIL'} ${v.kind} ${v.name}: ${v.detail}`)
  const failed = verdicts.filter((v) => !v.pass).length
  return `${lines.join('\n')}\n${failed === 0 ? 'Gate passed' : `Gate failed: ${failed} case(s)`}\n`
}
