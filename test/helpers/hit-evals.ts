import { scanDiff } from '../../src/diffcheck/index.js'
import { hitInput } from '../../src/policy/hit-classifier.js'
import { diffOf } from './diff.js'
import { RUN_SETTING_EVALS } from './run-setting-evals.js'
import { SETTINGS_FILE_EVALS } from './settings-file-evals.js'
import { TIMEOUT_HIT_EVALS } from './timeout-hit-evals.js'

/** The diffs behind the hit classifier evals whose fixture is the real `classify-prepare` input. */
export const HIT_EVALS = {
  ...TIMEOUT_HIT_EVALS,
  ...RUN_SETTING_EVALS,
  ...SETTINGS_FILE_EVALS,
} as const

/** What `classify-prepare` writes for the single uncertain hit of an eval's diff. */
export function evalInput(name: keyof typeof HIT_EVALS): string {
  const { path, lines, start } = HIT_EVALS[name]
  const hits = scanDiff(diffOf({ path, lines: [...lines], start }), ['tradeoff'])
  if (hits.length !== 1 || hits[0]!.answer !== 'uncertain') throw new Error(`${name} is not asked`)
  return hitInput(hits[0]!)
}
