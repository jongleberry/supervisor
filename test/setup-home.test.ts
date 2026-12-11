import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('test setup', () => {
  it('keeps the temp folder inside the per-file home, which setup removes after the file', () => {
    expect(process.env.HOME).toContain('supervisor-test-home-')
    expect(tmpdir()).toBe(join(process.env.HOME ?? '', 'tmp'))
  })
})
