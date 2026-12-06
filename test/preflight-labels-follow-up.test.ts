import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, done, makeLoop } from './helpers/loop.js'
import { fake, GOOD } from './helpers/preflight.js'

describe('supervisor preflight labels follow-up check', () => {
  afterEach(cleanupLoops)

  it('checks only the default follow-up label when labels.needsHuman is omitted (even with deprecated labels.automation)', async () => {
    for (const labels of [undefined, {}, { automation: 'automation' }]) {
      const loop = await makeLoop({ labels, scheduledPrompts: undefined })
      let graphqlArgs: string[] = []
      const result = await loop.cli(
        ['preflight'],
        fake({
          ...GOOD,
          ghGraphql: (args) => {
            graphqlArgs = args
            return done(JSON.stringify({ data: { r0: { l0: { name: 'follow-up' } } } }))
          },
        }).run,
      )
      expect(result.code).toBe(0)
      expect(result.stdout).toContain('ok   labels: 1 repo checked (follow-up)\n')
      expect(graphqlArgs).toContain('l0=follow-up')
      expect(graphqlArgs.join(' ')).not.toContain('l1=')
    }
  })

  it('checks a configured labels.followUp name with labels.needsHuman in one query and reports a missing one', async () => {
    const loop = await makeLoop({
      scheduledPrompts: undefined,
      labels: { needsHuman: 'needs-human', followUp: 'tracked' },
    })
    let calls = 0
    let graphqlArgs: string[] = []
    const result = await loop.cli(
      ['preflight'],
      fake({
        ...GOOD,
        ghGraphql: (args) => {
          calls += 1
          graphqlArgs = args
          return done(JSON.stringify({ data: { r0: { l0: { name: 'needs-human' }, l1: null } } }))
        },
      }).run,
    )
    expect(result.code).toBe(0)
    expect(calls).toBe(1)
    expect(graphqlArgs).toEqual(expect.arrayContaining(['l0=needs-human', 'l1=tracked']))
    expect(result.stdout).toContain('ok   labels: missing: example-org/example-repo (tracked)\n')
  })

  async function preflightWith(
    config: Record<string, unknown>,
    entry: Record<string, unknown>,
  ): Promise<{ args: string[]; stdout: string }> {
    const loop = await makeLoop(config)
    let args: string[] = []
    const result = await loop.cli(
      ['preflight'],
      fake({
        ...GOOD,
        ghGraphql: (graphqlArgs) => {
          args = graphqlArgs
          return done(JSON.stringify({ data: { r0: entry } }))
        },
      }).run,
    )
    expect(result.code).toBe(0)
    return { args, stdout: result.stdout }
  }

  it('checks the default scheduled prompt label when scheduledPrompts is configured', async () => {
    const { args, stdout } = await preflightWith(
      { scheduledPrompts: { glob: 'prompts/*.md' }, labels: {} },
      { l0: { name: 'follow-up' }, l1: { name: 'scheduled prompt' } },
    )
    expect(args).toEqual(expect.arrayContaining(['l0=follow-up', 'l1=scheduled prompt']))
    expect(stdout).toContain('ok   labels: 1 repo checked (follow-up, scheduled prompt)\n')
  })

  it('checks a configured labels.scheduledPrompt name and reports a missing one', async () => {
    const { args, stdout } = await preflightWith(
      { scheduledPrompts: { glob: 'prompts/*.md' }, labels: { scheduledPrompt: 'maintenance' } },
      { l0: { name: 'follow-up' }, l1: null },
    )
    expect(args).toContain('l1=maintenance')
    expect(stdout).toContain('ok   labels: missing: example-org/example-repo (maintenance)\n')
  })
})
