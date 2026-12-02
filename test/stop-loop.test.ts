import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW } from './helpers/loop.js'
import { makeWorld, ORG_ONLY } from './helpers/wait.js'

const STATUS = ['stop', '--status']
const LOOP_STATUS = ['stop', '--status', '--loop']
const RECORD = `{"at": "${NOW}", "reason": "loop moved"}`
const LOOP_PART = `"loopStopped": true, "loopAt": "${NOW}", "loopReason": "loop moved"`

describe('the loop-only stop switch', () => {
  afterEach(cleanupLoops)

  it('is a separate file that stop --status ignores and --loop reports', async () => {
    const loop = await makeLoop(ORG_ONLY)
    expect(await loop.cli(['stop', '--loop', '--reason', 'loop moved'])).toEqual({
      code: 0,
      stdout: `{${LOOP_PART}}\n`,
      stderr: '',
    })
    expect(await readFile(join(loop.stateDir, 'stop-loop'), 'utf8')).toBe(`${RECORD}\n`)
    await expect(stat(join(loop.stateDir, 'stop'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await loop.cli(STATUS)).toEqual({
      code: 0,
      stdout: `{"stopped": false, ${LOOP_PART}}\n`,
      stderr: '',
    })
    expect(await loop.cli(LOOP_STATUS)).toMatchObject({ code: 3 })
    expect((await loop.cli(['stop', '--loop'])).stdout).toContain('"loopReason": null')
  })

  it('exits 3 for stop --status under the full switch, and for --loop under either', async () => {
    const loop = await makeLoop(ORG_ONLY)
    expect((await loop.cli(LOOP_STATUS)).code).toBe(0)
    await loop.cli(['stop'])
    expect((await loop.cli(STATUS)).code).toBe(3)
    expect((await loop.cli(LOOP_STATUS)).code).toBe(3)
    await loop.cli(['stop', '--loop'])
    expect((await loop.cli(STATUS)).code).toBe(3)
    await loop.cli(['resume'])
    expect((await loop.cli(LOOP_STATUS)).code).toBe(0)
  })

  it('is cleared with the full switch by resume, and alone by resume --loop', async () => {
    const loop = await makeLoop(ORG_ONLY)
    await loop.cli(['stop', '--reason', 'full'])
    await loop.cli(['stop', '--loop', '--reason', 'loop moved'])
    expect(await loop.cli(['resume', '--loop'])).toEqual({
      code: 0,
      stdout: `{"loopStopped": false, "loopWas": ${RECORD}}\n`,
      stderr: '',
    })
    expect((await loop.cli(STATUS)).code).toBe(3)
    expect((await loop.cli(['resume', '--loop'])).stdout).toBe(
      '{"loopStopped": false, "loopWas": null}\n',
    )
    await loop.cli(['stop', '--loop', '--reason', 'loop moved'])
    expect((await loop.cli(['resume'])).stdout).toBe(
      `{"stopped": false, "loopStopped": false, "loopWas": ${RECORD}, ` +
        `"was": {"at": "${NOW}", "reason": "full"}}\n`,
    )
    expect((await loop.cli(LOOP_STATUS)).code).toBe(0)
  })

  it('refuses wait and sweep-start, and still records facts', async () => {
    const loop = await makeLoop(ORG_ONLY)
    await loop.cli(['stop', '--loop', '--reason', 'loop moved'])
    const path = join(loop.stateDir, 'stop-loop')
    const why = ` since ${NOW} (loop moved); "supervisor resume --loop" clears it\n`
    expect(await loop.cli(['state', 'sweep-start', '--id', 'a'])).toEqual({
      code: 3,
      stdout: '',
      stderr: `supervisor state sweep-start: stopped by ${path}${why}`,
    })
    const world = makeWorld()
    expect(await loop.cli(['wait'], world.run)).toEqual({
      code: 3,
      stdout: '',
      stderr: `supervisor wait: stopped by ${path}${why}`,
    })
    expect(world.calls).toEqual([])
    expect((await loop.cli(['state', 'sweep-done'])).code).toBe(0)
    await loop.cli(['resume', '--loop'])
    expect((await loop.cli(['state', 'sweep-start', '--id', 'a'])).code).toBe(0)
  })

  it('is listed in the main help and rejects arguments it cannot accept', async () => {
    const loop = await makeLoop(ORG_ONLY)
    expect((await loop.cli(['--help'])).stdout).toContain('--loop stops only the loop')
    for (const args of [
      ['resume', '--reason', 'x'],
      [...LOOP_STATUS, '--reason', 'x'],
    ]) {
      expect(await loop.cli(args)).toMatchObject({ code: 2, stdout: '' })
    }
    await expect(stat(join(loop.stateDir, 'stop-loop'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('names the full switch first when both are set', async () => {
    const loop = await makeLoop(ORG_ONLY)
    await loop.cli(['stop', '--loop'])
    await loop.cli(['stop'])
    const refused = await loop.cli(['state', 'sweep-start', '--id', 'a'])
    expect(refused.stderr).toContain(`${join(loop.stateDir, 'stop')} since`)
    expect(refused.stderr).toContain('"supervisor resume" clears it')
  })
})
