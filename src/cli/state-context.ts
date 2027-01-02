import type { Json } from '../lib/json.js'
import type { RunProcess } from '../lib/process.js'

/** What every `supervisor state` subcommand works with. */
export interface StateContext {
  /** The state directory. */
  dir: string
  /** How many scheduled-prompt runs to keep. */
  history: number
  /** How many scheduled prompts one sweep runs. */
  quota: number
  /** The distinct owners of the configured scopes, in order. */
  owners: string[]
  run: RunProcess
  /** The current UTC time, to the second. */
  now: () => string
  /** Print one value as a line of JSON. */
  print: (value: Json) => void
  write: (text: string) => void
}
