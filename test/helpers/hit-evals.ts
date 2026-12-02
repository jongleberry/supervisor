import { scanDiff } from '../../src/diffcheck/index.js'
import { hitInput } from '../../src/policy/hit-classifier.js'
import { diffOf } from './diff.js'

/** The diffs behind the hit classifier evals whose fixture is the real `classify-prepare` input. */
export const HIT_EVALS = {
  'hit-new-long-timeout': {
    path: 'vitest.config.ts',
    start: 5,
    lines: [
      ' export default defineConfig({',
      '   test: {',
      '     include: ["test/**/*.test.ts"],',
      '+    testTimeout: 120000,',
      '     coverage: { provider: "v8" },',
      '   },',
      ' })',
    ],
  },
  'hit-lowered-new-timeout': {
    path: 'playwright.config.ts',
    start: 4,
    lines: [
      ' export default defineConfig({',
      '   testDir: "./e2e",',
      '   retries: 0,',
      '+  timeout: 10000,',
      '   use: { baseURL: "http://localhost:3000" },',
      ' })',
    ],
  },
} as const

/** What `classify-prepare` writes for the single uncertain hit of an eval's diff. */
export function evalInput(name: keyof typeof HIT_EVALS): string {
  const { path, lines, start } = HIT_EVALS[name]
  const hits = scanDiff(diffOf({ path, lines: [...lines], start }), ['tradeoff'])
  if (hits.length !== 1 || hits[0]!.answer !== 'uncertain') throw new Error(`${name} is not asked`)
  return hitInput(hits[0]!)
}
