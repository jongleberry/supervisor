import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { validateConfigData } from '../src/cli/config-validate.js'
import type { SupervisorConfig } from '../src/config/types.js'

const example = JSON.parse(
  readFileSync(new URL('../examples/config.example.json', import.meta.url), 'utf8'),
) as SupervisorConfig

function validate(dismissStaleBotReviews: unknown) {
  return validateConfigData({
    ...example,
    mergeAuthority: { ...example.mergeAuthority, dismissStaleBotReviews },
  })
}

it('accepts an empty list or named review apps', () => {
  expect(validate([])).toEqual({ valid: true })
  expect(validate(['bot:example-review', 'bot:another'])).toEqual({ valid: true })
})

it.each(
  [true, 'bot:example', ['example'], ['bot:'], ['bot:*'], ['bot:example', 'bot:example']].map(
    (value) => ({ value }),
  ),
)('rejects invalid dismissal permission $value', ({ value }) => {
  expect(validate(value).valid).toBe(false)
})
