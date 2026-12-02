import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { hitKey, scanDiff } from '../src/diffcheck/index.js'
import { diffOf } from './helpers/diff.js'
import { cleanupLoops } from './helpers/loop.js'
import { policyLoop, record } from './helpers/merge-record.js'
import { fixture, HEAD, REPO } from './helpers/pull.js'

const DIFF = diffOf({ path: 'vitest.config.ts', lines: ['+  testTimeout: 5000,'], start: 12 })
const KEY = hitKey(scanDiff(DIFF)[0]!)
const PULL = { repository: REPO, number: 7, head: HEAD }

describe('supervisor state merge-record and an uncertain diff hit', () => {
  afterEach(cleanupLoops)

  async function classifiers(loop: Awaited<ReturnType<typeof policyLoop>>, content: object) {
    const path = join(dirname(loop.stateDir), 'classifiers.json')
    await writeFile(path, JSON.stringify(content))
    return path
  }

  it('refuses without an answer for the hit', async () => {
    const loop = await policyLoop()
    const refused = await record(loop, fixture({ diff: DIFF }))
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain('next step is "collect_classifiers"')
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses an answer that is not a no, and one for another hit', async () => {
    const loop = await policyLoop()
    const yes = { status: 'complete', outputs: { raises: 'yes' } }
    const path = await classifiers(loop, { pull: PULL, [KEY]: yes })
    const refused = await record(loop, fixture({ diff: DIFF }), ['--classifiers', path])
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain('next step is "escalate"')
    const other = await classifiers(loop, {
      pull: PULL,
      'supervisor/timeout-hit#000000000000': { status: 'complete', outputs: { raises: 'no' } },
    })
    const ignored = await record(loop, fixture({ diff: DIFF }), ['--classifiers', other])
    expect(ignored.stderr).toContain('next step is "collect_classifiers"')
  })

  it('refuses a hit answer for another head, or with no head', async () => {
    const loop = await policyLoop()
    const no = { status: 'complete', outputs: { raises: 'no' } }
    const stale = await classifiers(loop, { pull: { ...PULL, head: 'c'.repeat(40) }, [KEY]: no })
    expect(
      (await record(loop, fixture({ diff: DIFF }), ['--classifiers', stale])).stderr,
    ).toContain('is for head')
    const unbound = await classifiers(loop, { [KEY]: no })
    const refused = await record(loop, fixture({ diff: DIFF }), ['--classifiers', unbound])
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain("need 'pull'")
  })

  it('records the hit its answer cleared, with the answer', async () => {
    const loop = await policyLoop()
    const no = { status: 'complete', outputs: { raises: 'no' }, reason: 'below the default' }
    const path = await classifiers(loop, { pull: PULL, [KEY]: no })
    const done = await record(loop, fixture({ diff: DIFF }), ['--classifiers', path])
    expect(done).toMatchObject({ code: 0, stderr: '' })
    const [stored] = (await loop.state()).mergeRecords
    expect(stored.classifiers[KEY]).toEqual(no)
    expect(stored.clearedHits).toEqual([
      {
        key: KEY,
        rule: 'raises a timeout',
        file: 'vitest.config.ts',
        line: 12,
        text: '+testTimeout: 5000, (was: none)',
        reason: 'below the default',
      },
    ])
  })
})
