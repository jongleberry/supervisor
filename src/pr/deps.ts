import type { RunProcess } from '../lib/process.js'

/** What a pull request function needs from its caller. */
export interface PrDeps {
  /** Names the config file, and holds the ids of the session's terminal pane. */
  env: Record<string, string | undefined>
  /** Where the config file is looked for when `env` does not name one. */
  cwd: string
  runProcess: RunProcess
}
