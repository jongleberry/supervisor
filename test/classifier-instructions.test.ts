import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('classifier instructions', () => {
  it('agent body matches the skill reference, the one source other harnesses read', () => {
    const agent = read('agents/supervisor-classifier.md')
    const body = agent.replace(/^---\n[\s\S]*?\n---\n\n/, '')
    expect(body).not.toBe(agent)
    expect(body).toBe(read('skills/supervisor-classify/references/classifier.md'))
  })
})
