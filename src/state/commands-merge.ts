import { parseArgs } from 'node:util'
import { need, REPOSITORY, TEXT, UsageError, type StateContext } from './context.js'
import { dumps, get, isObject, type JsonObject } from '../lib/json.js'
import { PULL_REF } from './late-review.js'
import { logCheck, warnOnStderr } from '../policylog/store.js'
import { checkedForRecord, refuse } from './merge-check.js'
import { refuseOutsideEnforce } from './merge-scope.js'
import { refuseWhenStopped } from './stop.js'
import { arrayField, expectArray, loadState, saveState, withStateLock } from './store.js'

/** A full commit id: 40 hex digits, or 64 in a SHA-256 repository. */
const HEAD = /^([0-9a-f]{40}|[0-9a-f]{64})$/i

/**
 * Record one autonomous merge before it is made: the pull request, the head, the rules that allowed
 * it, the classifier results, the diff hits they cleared, the seats and who filled them, pr-shepherd's readiness answer, the review,
 * and the always-human check.
 */
export async function mergeRecord(args: string[], ctx: StateContext): Promise<number> {
  // Refused before the check, which calls GitHub and pr-shepherd and so holds no lock, and again
  // under the lock that appends, so a stop set during the check still refuses.
  const command = 'supervisor state merge-record'
  await refuseWhenStopped(ctx.dir, command)
  const flags = ['pr', 'head', 'review', 'always-human'] as const
  const options = { ...Object.fromEntries(flags.map((flag) => [flag, TEXT])), classifiers: TEXT }
  const { values } = parseArgs({ args, options }) as { values: Record<string, string | undefined> }
  const [pr, given, review, alwaysHuman] = flags.map((flag) => {
    const value = need(values[flag], flag).trim()
    if (value === '') {
      throw new UsageError(`--${flag} must not be empty`)
    }
    return value
  }) as [string, string, string, string]
  const ref = PULL_REF.exec(pr)
  if (!ref) {
    refuse(`--pr '${pr}' must look like owner/repo#N`)
  }
  if (!HEAD.test(given)) {
    refuse(`--head '${given}' must be a full commit id`)
  }
  refuseOutsideEnforce(ctx.loaded, `${ref[1]}/${ref[2]}`, 'merge-record')
  const head = given.toLowerCase()
  const allowed = await checkedForRecord(pr, head, values.classifiers, ctx)
  const record: JsonObject = {
    pr,
    head,
    at: ctx.now(),
    rules: allowed.rules,
    classifiers: allowed.classifiers,
    clearedHits: allowed.clearedHits,
    seats: allowed.seats,
    readiness: allowed.readiness,
    review,
    alwaysHuman,
  }
  let recorded = false
  try {
    await withStateLock(ctx.dir, async () => {
      await refuseWhenStopped(ctx.dir, command)
      const state = await loadState(ctx.dir)
      arrayField(state, 'mergeRecords').push(record)
      await saveState(ctx.dir, state)
    })
    recorded = true
  } finally {
    await logCheck(ctx.dir, allowed.check, 'merge-record', ctx.now(), warnOnStderr, recorded)
  }
  ctx.print(record)
  return 0
}

function hasRule(record: JsonObject, text: string): boolean {
  const rules = Array.isArray(record.rules) ? record.rules : []
  return rules.some(
    (rule) =>
      isObject(rule) &&
      typeof rule.purpose === 'string' &&
      rule.purpose.toLowerCase().includes(text.toLowerCase()),
  )
}

/** Print the merge records, one JSON line each, for one repository or one rule purpose. */
export async function mergeRecords(args: string[], ctx: StateContext): Promise<number> {
  const { values } = parseArgs({ args, options: { repo: TEXT, rule: TEXT } })
  const { repo, rule } = values
  if (repo !== undefined && !REPOSITORY.test(repo)) {
    throw new UsageError(`--repo '${repo}' must look like owner/repo`)
  }
  const prefix = `${repo}#`.toLowerCase()
  const state = await loadState(ctx.dir)
  for (const record of expectArray(get(state, 'mergeRecords') ?? [], 'mergeRecords')) {
    const pr = isObject(record) && typeof record.pr === 'string' ? record.pr : ''
    const inRepo = repo === undefined || pr.toLowerCase().startsWith(prefix)
    const byRule = rule === undefined || (isObject(record) && hasRule(record, rule))
    if (inRepo && byRule) {
      ctx.write(`${dumps(record)}\n`)
    }
  }
  return 0
}
