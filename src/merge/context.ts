import type { LoadedConfig } from '../config/load.js'
import type { RunProcess } from '../lib/process.js'
import type { ShepherdStatus } from '../policy/facts-readiness.js'
import type { ShepherdStack } from '../shepherd/stack.js'

/** What the merge gate works with: where it records, and how it reads GitHub and pr-shepherd. */
export interface MergeContext {
  /** The state directory, which holds the merge records, the stop switch and the decision log. */
  dir: string
  /** The supervisor config, whose scopes decide where a merge may be recorded. */
  loaded: LoadedConfig
  run: RunProcess
  /** The environment the policy check resolves its config from. */
  env: Record<string, string | undefined>
  shepherdStatus: ShepherdStatus
  /** pr-shepherd's read of one native stack, for `recordStackMerge`. */
  shepherdStack: ShepherdStack
  /** The current UTC time, to the second. */
  now: () => string
}
