import * as fs from 'node:fs'
import { expect, it, vi } from 'vitest'
import { validateConfigData } from '../src/cli/config-validate.js'

vi.mock('node:fs', { spy: true })

it('validates for the first time after an upgrade removes the installed schema', () => {
  const config = JSON.parse(
    fs.readFileSync(new URL('../examples/config.example.json', import.meta.url), 'utf8'),
  )
  vi.mocked(fs.readFileSync).mockImplementation(() => {
    throw new Error('ENOENT: package removed')
  })
  expect(validateConfigData(config)).toEqual({ valid: true })
})
