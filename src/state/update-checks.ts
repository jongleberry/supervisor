import { UsageError } from './context.js'
import { isObject } from '../lib/json.js'
import { arrayField, updateState } from './store.js'

/**
 * Remove the `pendingUpdateChecks` entries a finished update check covered, and keep the rest, so a
 * repository the wait queued while the check ran is still queued. A repository is `<owner>/<name>`
 * with an optional `:<ecosystem>,...` suffix (as given to `updateCheckScript`, with the owner). With
 * `through` (the ISO time when the check began), an entry queued at or after that time stays too
 * (times have one-second precision).
 */
export async function finishUpdateChecks(
  dir: string,
  repositories: readonly string[],
  through?: string,
): Promise<{ removed: number; remaining: number }> {
  const began = through === undefined ? undefined : Date.parse(through)
  if (began !== undefined && Number.isNaN(began)) {
    throw new UsageError('--through must be an ISO time')
  }
  const done = new Set(repositories.map((repo) => repo.split(':')[0]!.toLowerCase()))
  return await updateState(dir, (state) => {
    const pending = arrayField(state, 'pendingUpdateChecks')
    const kept = pending.filter((entry) => {
      if (
        !isObject(entry) ||
        typeof entry.repo !== 'string' ||
        !done.has(entry.repo.toLowerCase())
      ) {
        return true
      }
      // A time that cannot be read counts as old: the entry is as stale as the check that covered it.
      return began !== undefined && Date.parse(String(entry.at)) >= began
    })
    state.pendingUpdateChecks = kept
    return { removed: pending.length - kept.length, remaining: kept.length }
  })
}
