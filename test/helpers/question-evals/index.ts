import type { QuestionEval } from './case.js'
import { EXCLUSION_EVALS } from './exclusions.js'
import { REMOVAL_EVALS } from './removals.js'
import { RETRY_EVALS } from './retries.js'
import { SERIAL_EVALS } from './serial.js'
import { SKIP_EVALS } from './skips.js'
import { SNAPSHOT_EVALS } from './snapshots.js'
import { TIMEOUT_EVALS } from './timeouts.js'

/** Every eval case of the built-in questions, by the name of its directory. */
export const QUESTION_EVALS: Record<string, QuestionEval> = {
  ...RETRY_EVALS,
  ...SKIP_EVALS,
  ...EXCLUSION_EVALS,
  ...SERIAL_EVALS,
  ...TIMEOUT_EVALS,
  ...REMOVAL_EVALS,
  ...SNAPSHOT_EVALS,
}
