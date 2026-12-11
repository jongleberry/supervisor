import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sweep = readFileSync(new URL('../skills/supervisor-sweep/SKILL.md', import.meta.url), 'utf8')
const phaseG4 = sweep.slice(sweep.indexOf('## Phase G4'), sweep.indexOf('## Phase P'))

describe('supervisor-sweep Phase G4 text', () => {
  it('keeps a pass narrowed by repository from stamping the scheduled G4 job', () => {
    // The text wraps at any space, so compare with whitespace collapsed.
    const text = phaseG4.replace(/\s+/g, ' ')
    expect(text).toContain('narrowed with `--owner` or `--repo`')
    expect(text).toContain('never stamps `addedPhaseRunAt.G4`')
    expect(text).toContain("Leave `G4` out of that run's `sweep-done --phases`")
    expect(text).toContain('end it with `supervisor state sweep-release --id <id>`')
  })

  it('keeps a sweep narrowed by repository from setting lastSweepAt', () => {
    const text = sweep.replace(/\s+/g, ' ')
    expect(text).toContain(
      'A sweep narrowed with `--owner` or `--repo` and no `--phase` covered only some repositories, so it never sets `lastSweepAt`',
    )
    expect(text).toContain('ends with `supervisor state sweep-release --id <id>`')
  })
})
