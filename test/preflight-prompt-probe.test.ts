import { describe, expect, it } from 'vitest'
import { holdsPrompts, promptProbe } from '../src/cli/preflight-prompt-probe.js'

function tree(...entries: [string, string][]): unknown {
  return { entries: entries.map(([name, type]) => ({ name, type })) }
}

describe('promptProbe', () => {
  it('lists the directory in front of a one-segment wildcard and matches its files', () => {
    const probe = promptProbe('docs/prompts/scheduled/*.md')
    expect(probe.expression).toBe('HEAD:docs/prompts/scheduled')
    expect(holdsPrompts(probe, tree(['a.md', 'blob']))).toBe(true)
    expect(holdsPrompts(probe, tree(['a.md', 'tree'], ['b.txt', 'blob']))).toBe(false)
  })

  it('lists the root for a glob with no directory or a leading slash', () => {
    expect(promptProbe('*.md').expression).toBe('HEAD:')
    expect(promptProbe('/prompts/?.md').expression).toBe('HEAD:prompts')
    expect(promptProbe('./*.md').expression).toBe('HEAD:')
    expect(promptProbe('./docs//./prompts/*.md').expression).toBe('HEAD:docs/prompts')
  })

  it('matches one named file for a glob with no wildcard', () => {
    const probe = promptProbe('ops/weekly.md')
    expect(probe.expression).toBe('HEAD:ops')
    expect(holdsPrompts(probe, tree(['weekly.md', 'blob']))).toBe(true)
    expect(holdsPrompts(probe, tree(['daily.md', 'blob']))).toBe(false)
  })

  it('counts any existing prefix for a shape one listing cannot settle', () => {
    for (const glob of [
      'prompts/**/*.md',
      'prompts/*/run.md',
      'prompts/{a,b}.md',
      'prompts/[ab].md',
      'prompts/**',
    ]) {
      const probe = promptProbe(glob)
      expect(probe.expression).toBe('HEAD:prompts')
      expect(holdsPrompts(probe, {})).toBe(true)
      expect(holdsPrompts(probe, null)).toBe(false)
    }
  })

  it('finds no prompt in a missing directory or a malformed listing', () => {
    const probe = promptProbe('prompts/*.md')
    expect(holdsPrompts(probe, null)).toBe(false)
    expect(holdsPrompts(probe, { entries: 'x' })).toBe(false)
    expect(
      holdsPrompts(probe, { entries: [null, { name: 1, type: 'blob' }, { name: 'a.md' }] }),
    ).toBe(false)
  })
})
