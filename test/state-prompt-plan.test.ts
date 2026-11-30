import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW, type Loop } from './helpers/loop.js'

const [A, B, C] = ['o/r:a.md', 'o/r:b.md', 'o/r:c.md']
const run = (prompt: string, lap: number) => ({
  prompt,
  runId: `run-${prompt}-${lap}`,
  at: NOW,
  outcome: 'draft PR',
  lap,
})

async function plan(loop: Loop, entries: string[], extra: string[] = []) {
  const result = await loop.cli([
    'state',
    'sp-plan',
    ...entries.flatMap((e) => ['--entry', e]),
    ...extra,
  ])
  return { ...result, json: result.stdout ? JSON.parse(result.stdout) : undefined }
}

describe('supervisor state sp-plan', () => {
  afterEach(cleanupLoops)

  it('starts lap 1 at the first sorted entry when there is no state', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 2 } })
    const { json } = await plan(loop, [C, A, B, A])
    expect(json).toEqual({
      next: A,
      lap: 1,
      window: [
        { prompt: A, lap: 1, skip: false },
        { prompt: B, lap: 1, skip: false },
      ],
      after: { prompt: C, lap: 1 },
      select: [A, B],
    })
  })

  it('sorts by repository before path, and prints an empty plan for no entries', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 4 } })
    const { json } = await plan(loop, ['o/r:z:1.md', 'o/r-x:a.md', 'o/r:z:2.md', 'o/r:z:0.md'])
    expect(json.window.map((e: { prompt: string }) => e.prompt)).toEqual([
      'o/r:z:0.md',
      'o/r:z:1.md',
      'o/r:z:2.md',
      'o/r-x:a.md',
    ])
    expect((await plan(loop, [])).json).toEqual({
      next: null,
      lap: null,
      window: [],
      after: null,
      select: [],
    })
  })

  it('moves to the next lap after a full pass and wraps the window onto the lap after', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 2 } })
    await loop.seed({ scheduledPrompts: { next: C, runs: [run(A, 1), run(B, 1)] } })
    expect((await plan(loop, [A, B, C])).json).toMatchObject({
      lap: 1,
      window: [
        { prompt: C, lap: 1, skip: false },
        { prompt: A, lap: 2, skip: false },
      ],
    })
    await loop.seed({ scheduledPrompts: { next: A, runs: [run(A, 1), run(B, 1), run(C, 1)] } })
    expect((await plan(loop, [A, B, C])).json.lap).toBe(2)
    await loop.seed({ scheduledPrompts: { next: B, runs: [run(C, 1), run(A, 2)] } })
    expect((await plan(loop, [A, B, C])).json).toMatchObject({ next: B, lap: 2 })
  })

  it('does not run a prompt twice in a lap when quota drops mid-rotation', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 1 } })
    await loop.seed({ scheduledPrompts: { next: A, runs: [run(B, 1)] } })
    expect((await plan(loop, [A, B, C])).json).toMatchObject({
      lap: 1,
      window: [{ prompt: A, lap: 1, skip: false }],
    })
    await loop.seed({ scheduledPrompts: { next: B, runs: [run(A, 1), run(B, 1)] } })
    expect((await plan(loop, [A, B, C])).json).toMatchObject({
      lap: 2,
      select: [B],
    })
  })

  it('skips prompts that finished early in the interrupted rotation', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 3 } })
    await loop.seed({ scheduledPrompts: { next: A, runs: [run(B, 1)] } })
    const { json } = await plan(loop, [A, B, C])
    expect(json.window.map((e: { skip: boolean }) => e.skip)).toEqual([false, true, false])
    expect(json.select).toEqual([A, C])
    expect(json.after).toEqual({ prompt: A, lap: 2 })
  })

  it('handles a list no longer than quota, and a next that left the list', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 5 } })
    await loop.seed({ scheduledPrompts: { next: B, runs: [run(A, 3), run(B, 2)] } })
    expect((await plan(loop, [A, B])).json).toMatchObject({
      next: B,
      lap: 3,
      window: [
        { prompt: B, lap: 3, skip: false },
        { prompt: A, lap: 4, skip: false },
      ],
    })
    await loop.seed({ scheduledPrompts: { next: 'o/gone:x.md', runs: [run('o/gone:x.md', 9)] } })
    expect((await plan(loop, [A, B])).json).toMatchObject({ next: A, lap: 1 })
  })

  it('ignores legacy runs without a lap and caps select to the budget', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 3 } })
    const legacy = { prompt: A, runId: 'old', at: NOW, outcome: 'draft PR' }
    await loop.seed({ scheduledPrompts: { runs: [legacy, 'junk', { prompt: 1, lap: 1 }] } })
    const { json } = await plan(loop, [A, B, C], ['--budget', '2'])
    expect(json).toMatchObject({ lap: 1, select: [A, B] })
    expect(json.window).toHaveLength(3)
    expect((await plan(loop, [A, B], ['--budget', '0'])).json.select).toEqual([])
  })

  it('writes nothing and rejects a bad budget', async () => {
    const loop = await makeLoop()
    await plan(loop, [A])
    await expect(loop.state()).rejects.toThrow('ENOENT')
    const bad = await plan(loop, [A], ['--budget', 'x'])
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain("--budget must be a non-negative integer, got 'x'")
  })
})
