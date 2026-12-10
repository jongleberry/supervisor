import { it } from 'vitest'
import { hitsFor } from './helpers/diff.js'
it('x', () => {
  for (const [p, l] of [
    ['test/fixtures/run.yml', '+  run_attempt: 3'],
    ['test/fixtures/run.yml', '+  retries: 3'],
    ['test/fixtures/run.yml', '+  max_attempts: 3'],
    ['test/a.test.ts', '+  run_attempt: 3'],
    ['test/a.test.ts', '+  max_retries: 3'],
  ])
    console.log(p, l, hitsFor('tradeoff', { path: p!, lines: [l!], start: 3 }))
})
