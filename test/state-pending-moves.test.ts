import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, type Loop } from './helpers/loop.js'

const KEY = 'example-org/example.js#12'
const MOVE = { head: 'a'.repeat(40), at: '2026-01-01T00:00:00Z', step: 'dequeue' }

const setMove = (loop: Loop, value: unknown) =>
  loop.cli(['state', 'set', 'pendingMoves', KEY, '--json', JSON.stringify(value)])

describe('pendingMoves in state.json', () => {
  afterEach(cleanupLoops)

  it('records a move per pull request, advances its step, shows it and removes it', async () => {
    const loop = await makeLoop()
    expect((await setMove(loop, MOVE)).code).toBe(0)
    const enqueue = { ...MOVE, jump: true, step: 'enqueue', at: '2026-01-01T00:00:05Z' }
    expect((await setMove(loop, enqueue)).code).toBe(0)
    expect((await loop.state()).pendingMoves).toEqual({ [KEY]: enqueue })
    const shown = await loop.cli(['state', 'show', 'pendingMoves'])
    expect(JSON.parse(shown.stdout)).toEqual({ [KEY]: enqueue })
    const removed = await loop.cli(['state', 'remove', 'pendingMoves', KEY])
    expect(removed.stdout).toBe(`{"pendingMoves.${KEY}": "removed"}\n`)
    expect((await loop.state()).pendingMoves).toEqual({})
  })

  it.each([
    [{ head: MOVE.head, at: MOVE.at }, "must have required property 'step'"],
    [{ ...MOVE, step: 'done' }, 'step must be equal to one of the allowed values'],
    [{ ...MOVE, head: 'main' }, 'head must match pattern'],
    [{ ...MOVE, at: 'yesterday' }, 'at must match pattern'],
    [{ ...MOVE, jump: 'yes' }, 'jump must be boolean'],
    [{ ...MOVE, extra: 1 }, 'must NOT have additional properties ("extra")'],
  ])('refuses a bad record %#', async (value, problem) => {
    const loop = await makeLoop()
    const set = await setMove(loop, value)
    expect(set.code).toBe(1)
    expect(set.stderr).toContain(problem)
  })
})
