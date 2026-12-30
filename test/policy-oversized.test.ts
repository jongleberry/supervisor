import { readdir } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { classifyGh, policy, PR, tempDir } from './helpers/classify.js'
import { diffOf } from './helpers/diff.js'
import { check, fixture, policyDir } from './helpers/pull.js'
import { removals } from './helpers/removals.js'

it.each([
  ['classify-single', diffOf({ path: 'src/a.ts', lines: Array(32).fill('+' + 'é'.repeat(4094)) })],
  [
    'pull-facts',
    removals.absent + diffOf({ path: 'src/a.ts', lines: Array(10).fill('+' + '界'.repeat(9000)) }),
  ],
] as const)(
  'escalates an oversized input through prepare, collect and check (%s)',
  async (dir, diff) => {
    const out = await tempDir()
    const { run } = classifyGh({ diff })
    const prepared = await policy(
      ['classify-prepare', ...PR, '--dir', policyDir(dir), '--out', out],
      run,
    )
    const reason = 'Classifier input exceeds 256 KiB. A person must decide.'
    expect(JSON.parse(prepared.stdout).classifiers).toEqual([
      expect.objectContaining({ error: reason }),
    ])
    expect(await readdir(out)).toEqual(['manifest.json'])
    const collected = await policy(['classify-collect', '--out', out], run)
    expect(collected.stderr).toContain(reason)
    const result = await check(fixture({ diff }), [
      '--dir',
      policyDir('pull-facts'),
      '--classifiers',
      collected.stdout.trim(),
      '--json',
    ])
    const json = JSON.parse(result.stdout)
    expect(json.policyNextStep.action).toBe('merge')
    expect(json.nextStep).toEqual({ action: 'escalate', reason })
  },
)
