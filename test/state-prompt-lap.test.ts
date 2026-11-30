import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW, type Loop } from './helpers/loop.js'

const [A, B, C] = ['o/r:a.md', 'o/r:b.md', 'o/r:c.md']

async function plan(loop: Loop, entries: string[]) {
  const result = await loop.cli(['state', 'sp-plan', ...entries.flatMap((e) => ['--entry', e])])
  return JSON.parse(result.stdout)
}

/** Run every selected prompt, then record each as the skill does: next and its lap from `after`. */
async function sweep(loop: Loop, entries: string[]): Promise<string[]> {
  const { select, window, after } = await plan(loop, entries)
  for (const prompt of select) {
    const { lap } = window.find((e: { prompt: string }) => e.prompt === prompt)
    const record = ['state', 'sp-record', '--prompt', prompt, '--run-id', `run-${prompt}-${lap}`]
    const result = await loop.cli(
      record
        .concat(['--outcome', 'draft PR', '--lap', String(lap)])
        .concat(['--next', after.prompt, '--next-lap', String(after.lap)]),
    )
    expect(result.code).toBe(0)
  }
  return select
}

describe('scheduled-prompt rotation lap stored in state', () => {
  afterEach(cleanupLoops)

  it('runs C in lap 1 and does not re-run B after B finished early', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 1 } })
    const early = { prompt: B, runId: 'early', at: NOW, outcome: 'draft PR', lap: 1 }
    await loop.seed({ scheduledPrompts: { next: A, runs: [early] } })

    expect(await sweep(loop, [A, B, C])).toEqual([A])
    expect((await loop.state()).scheduledPrompts).toMatchObject({ next: B, lap: 1 })
    expect(await sweep(loop, [A, B, C])).toEqual([C])
    expect((await loop.state()).scheduledPrompts).toMatchObject({ next: A, lap: 2 })
    expect(await sweep(loop, [A, B, C])).toEqual([A])
  })

  it('keeps advancing the lap when the rotation is longer than the history', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 1, history: 2 } })
    const entries = ['a', 'b', 'c', 'd', 'e'].map((name) => `o/r:${name}.md`)
    const ran: string[] = []
    for (let sweeps = 0; sweeps < 7; sweeps++) {
      ran.push(...(await sweep(loop, entries)))
    }
    expect(ran).toEqual([...entries, entries[0], entries[1]])
    const { scheduledPrompts } = await loop.state()
    expect(scheduledPrompts.runs).toHaveLength(5)
    expect(scheduledPrompts).toMatchObject({ next: entries[2], lap: 2 })
  })

  it('does not rerun an early finisher whose record fell out of the history', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 2, history: 2 } })
    const D = 'o/r:d.md'
    const entries = [A, B, C, D]
    const record = (prompt: string) =>
      loop.cli(
        [
          'state',
          'sp-record',
          '--prompt',
          prompt,
          '--run-id',
          `run-${prompt}`,
          '--lap',
          '1',
        ].concat(['--outcome', 'incomplete', '--next', A, '--next-lap', '1']),
      )
    await loop.seed({ scheduledPrompts: { next: A, lap: 1 } })
    // A stays unfinished while B, C and D finish in later sweeps, so `next` never leaves A.
    for (const prompt of [B, C, D]) {
      await record(prompt)
    }
    const { runs } = (await loop.state()).scheduledPrompts
    expect(runs.map((run: { prompt: string }) => run.prompt)).toEqual([B, C, D])
    const { select } = await plan(loop, entries)
    expect(select).toEqual([A])
  })

  it('uses the stored lap, and derives it only when absent or when next left the list', async () => {
    const loop = await makeLoop({ scheduledPrompts: { quota: 2 } })
    const run = { prompt: A, runId: 'r', at: NOW, outcome: 'draft PR', lap: 1 }
    await loop.seed({ scheduledPrompts: { next: B, lap: 5, runs: [run] } })
    expect(await plan(loop, [A, B])).toMatchObject({
      lap: 5,
      window: [
        { prompt: B, lap: 5, skip: false },
        { prompt: A, lap: 6, skip: false },
      ],
      after: { prompt: B, lap: 6 },
    })
    await loop.seed({ scheduledPrompts: { next: B, runs: [run] } })
    expect(await plan(loop, [A, B])).toMatchObject({ lap: 1 })
    await loop.seed({ scheduledPrompts: { next: 'o/gone:x.md', lap: 7, runs: [run] } })
    expect(await plan(loop, [A, B])).toMatchObject({ next: A, lap: 2 })
  })
})
