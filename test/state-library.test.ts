import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  addWatch,
  appendValue,
  finishSweep,
  finishUpdateChecks,
  loadState,
  planPromptRuns,
  recordPromotion,
  recordPromptRun,
  setLoopStop,
  setNextPrompt,
  setValue,
  startSweep,
  StateError,
  StoppedError,
  UsageError,
} from '../src/state/index.js'

const NOW = '2026-01-02T03:04:05Z'
const now = () => NOW
const REPOSITORY = 'example-org/example.js'

describe('the state functions, called without the command', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'supervisor-state-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('keep every update when many run at once, so each takes the lock itself', async () => {
    const counts = await Promise.all(
      Array.from({ length: 8 }, (_, index) => appendValue(dir, ['intake'], index)),
    )
    expect(counts.toSorted()).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(await readdir(dir)).toEqual(['state.json'])
  })

  it.each([-1, 0.5, Number.NaN])('refuse %d as a number of runs to keep or plan', async (count) => {
    const run = { prompt: 'a', runId: '1', outcome: 'ok', lap: 1 }
    await recordPromptRun(dir, run, { next: 'a' }, 3, now)
    const before = await loadState(dir)
    await expect(recordPromptRun(dir, run, { next: 'a' }, count, now)).rejects.toThrow(UsageError)
    expect(await loadState(dir)).toEqual(before)
    const entries = ['b', 'c', 'd']
    await expect(planPromptRuns(dir, { entries, quota: count })).rejects.toThrow(UsageError)
    await expect(planPromptRuns(dir, { entries, quota: 2, budget: count })).rejects.toThrow(
      UsageError,
    )
  })

  it.each([0.5, Number.NaN])('refuse to keep %d items of a list', async (keep) => {
    await expect(appendValue(dir, ['intake'], 1, keep)).rejects.toThrow(UsageError)
    expect(await loadState(dir)).toEqual({})
  })

  it('watch the pull requests given, even when the caller then empties its list', async () => {
    const prs = [`${REPOSITORY}#1`]
    const run = async () => {
      prs.length = 0
      return { code: 0, stdout: '', stderr: '' }
    }
    const [watch] = await addWatch(dir, { id: 'w', notify: 's', prs }, now, run)
    expect(watch).toMatchObject({ prs: [`${REPOSITORY}#1`], merged: [] })
  })

  it('refuse to start a sweep while the loop is stopped', async () => {
    await setLoopStop(dir, NOW, undefined)
    await expect(startSweep(dir, { id: 'a' }, now)).rejects.toThrow(StoppedError)
    expect(await loadState(dir)).toEqual({})
  })

  it('keep a live claim when the limit is not a number', async () => {
    await startSweep(dir, { id: 'a' }, now)
    await expect(startSweep(dir, { id: 'b', ttlMinutes: Number.NaN }, now)).rejects.toThrow(
      UsageError,
    )
    expect((await loadState(dir)).sweep).toEqual({ id: 'a', startedAt: NOW })
  })

  it('refuse an unknown phase, which the schema alone would accept', async () => {
    const phases = ['Z'] as unknown as ['A']
    await expect(finishSweep(dir, { id: 'a', phases }, now)).rejects.toThrow(UsageError)
    expect(await loadState(dir)).toEqual({})
  })

  it('keep the queued update checks when the time cannot be read', async () => {
    const queued = [{ repo: REPOSITORY, at: NOW }]
    await setValue(dir, ['pendingUpdateChecks'], queued)
    await expect(finishUpdateChecks(dir, [REPOSITORY], 'soon')).rejects.toThrow(UsageError)
    expect((await loadState(dir)).pendingUpdateChecks).toEqual(queued)
  })

  it('refuse a promotion without a real pull request number or repository', async () => {
    const promoted = { repository: REPOSITORY, closedAt: NOW }
    for (const pr of [0, 1.5]) {
      await expect(recordPromotion(dir, { ...promoted, pr })).rejects.toThrow(UsageError)
    }
    await expect(recordPromotion(dir, { ...promoted, pr: 1, forget: -1 })).rejects.toThrow(
      UsageError,
    )
    const elsewhere = { repository: 'example.js', windowEnd: NOW }
    await expect(recordPromotion(dir, elsewhere)).rejects.toThrow('one <owner>/<repo> is required')
    expect(await loadState(dir)).toEqual({})
  })

  it('write nothing that breaks the schema', async () => {
    await expect(setNextPrompt(dir, { next: 'a', lap: 1.5 })).rejects.toThrow(StateError)
    expect(await loadState(dir)).toEqual({})
  })

  it('never split a key that holds a dot', async () => {
    await setValue(dir, ['lateReview', REPOSITORY], {})
    expect((await loadState(dir)).lateReview).toEqual({ [REPOSITORY]: {} })
    await expect(setValue(dir, [`lateReview.${REPOSITORY}`], {})).rejects.toThrow(StateError)
  })
})
