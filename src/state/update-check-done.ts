import { parseArgs } from 'node:util'
import { TEXT, TEXTS, UsageError, type StateContext } from './context.js'
import { isObject } from '../lib/json.js'
import { arrayField, loadState, saveState } from './store.js'

/**
 * Remove the `pendingUpdateChecks` entries a finished update check covered, and keep the rest, so a
 * repository the wait queued while the check ran is still queued. `--repo` is `<owner>/<name>` with
 * an optional `:<ecosystem>,...` suffix (as given to `update-check-script`, with the owner). With
 * `--through <ISO time>` (when the check began), an entry queued at or after that time stays too (times have one-second precision).
 */
export async function updateCheckDone(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { repo: TEXTS, through: TEXT } })
  if (values.repo === undefined) {
    throw new UsageError('--repo is required')
  }
  const through = values.through === undefined ? undefined : Date.parse(values.through)
  if (through !== undefined && Number.isNaN(through)) {
    throw new UsageError('--through must be an ISO time')
  }
  const done = new Set(values.repo.map((repo) => repo.split(':')[0]!.toLowerCase()))
  const state = await loadState(ctx.dir)
  const pending = arrayField(state, 'pendingUpdateChecks')
  const kept = pending.filter((entry) => {
    if (!isObject(entry) || typeof entry.repo !== 'string' || !done.has(entry.repo.toLowerCase())) {
      return true
    }
    // A time that cannot be read counts as old: the entry is as stale as the check that covered it.
    return through !== undefined && Date.parse(String(entry.at)) >= through
  })
  state.pendingUpdateChecks = kept
  await saveState(ctx.dir, state)
  ctx.print({ removed: pending.length - kept.length, remaining: kept.length })
}
