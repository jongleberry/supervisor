import { describe, expect, it } from 'vitest'
import { parseSessions } from '../src/pr/session-match.js'

const live = (entries: unknown[]) => parseSessions(JSON.stringify(entries))

describe('parseSessions errors', () => {
  it('rejects a bare id, naming its index and a bounded, escaped id after the reason', () => {
    const message = (entries: unknown[]): string => {
      try {
        live(entries)
      } catch (error) {
        return (error as Error).message
      }
      return ''
    }
    expect(message([{ id: 'ok', harness: 'claude' }, 'plain-id'])).toContain(
      '--sessions entry 1 "plain-id"',
    )
    expect(message([{ id: 'x', pane: 'w1:p1', machine: 'studio' }])).toBe(
      '--sessions entry 0 has an id without a harness; the sweep writes typed entries: id "x"',
    )
    const long = message([{ id: 'i'.repeat(200) }])
    expect(long.indexOf('without a harness')).toBeLessThan(long.indexOf('id "iii'))
    expect(long).toContain(`id "${'i'.repeat(77)}`)
    expect(long).not.toContain('i'.repeat(80))
    const lines = message([{ id: 'a\nb' }])
    expect(lines).toContain('id "a\\nb"')
    expect(lines).not.toContain('\n')
    expect(message([{ name: 'x' }])).toContain('entry 0 {"name":"x"} needs an id')
  })
})
