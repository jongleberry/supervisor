import { readFile } from 'node:fs/promises'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'

describe('the published state schema', () => {
  it('compiles with a standalone strict validator and accepts an empty state', async () => {
    const schema = JSON.parse(await readFile('schemas/state.json', 'utf8')) as object
    const validate = new Ajv2020({ strict: true }).compile(schema)
    expect(validate({})).toBe(true)
    expect(validate({ missRateReports: { 'a/b': { through: '2026-01-07' } } })).toBe(true)
    expect(validate({ missRateReports: { 'a/b': { through: 'soon' } } })).toBe(false)
  })
})
