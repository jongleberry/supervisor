import { coveringScopes, inReportMode } from '../config/repos.js'
import type { LoadedConfig } from '../config/load.js'
import { StateError } from '../state/store.js'

/**
 * Refuse a merge in a repository the supervisor may not act on: one no scope covers, or one every
 * covering scope runs in `report` mode. `name` prefixes the message (`merge-record`, `merge-stack`).
 * Runs before any GitHub or pr-shepherd call.
 */
export function refuseOutsideEnforce(loaded: LoadedConfig, repository: string, name: string): void {
  if (coveringScopes(loaded, repository).length === 0) {
    throw new StateError(
      `${name}: no scope in the supervisor config covers ${repository}, so the supervisor merges nothing there`,
    )
  }
  if (inReportMode(loaded, repository)) {
    throw new StateError(
      `${name}: ${repository} is in a report-mode scope, so the supervisor merges nothing there`,
    )
  }
}
