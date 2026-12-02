import { chmod, mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { withStateLock } from '../src/state/store.js'
import { cleanupLoops, makeLoop } from './helpers/loop.js'
import { ORG_ONLY } from './helpers/wait.js'

const SWEEP = ['state', 'sweep-start', '--id', 'a']

/** Start sweep-start while the lock is held, set the switch meanwhile, then release the lock. */
async function stopWhileWaitingForLock(stopArgs: string[]) {
  const loop = await makeLoop(ORG_ONLY)
  const { started } = await withStateLock(loop.stateDir, async () => {
    const started = loop.cli(SWEEP)
    // The command passes its pre-lock check, then waits for the lock.
    await new Promise((resolve) => setTimeout(resolve, 300))
    await loop.cli(stopArgs)
    // Wrapped, so the lock is released before the waiting command is awaited.
    return { started }
  })
  return { loop, pending: await started }
}

describe('a stop set while sweep-start waits for the state lock', () => {
  afterEach(cleanupLoops)

  it('refuses under the lock for the loop-only switch', async () => {
    const { loop, pending } = await stopWhileWaitingForLock(['stop', '--loop'])
    expect(pending).toMatchObject({ code: 3, stdout: '' })
    expect(pending.stderr).toContain(join(loop.stateDir, 'stop-loop'))
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses under the lock for the full switch', async () => {
    const { loop, pending } = await stopWhileWaitingForLock(['stop'])
    expect(pending).toMatchObject({ code: 3, stdout: '' })
    expect(pending.stderr).toContain(`${join(loop.stateDir, 'stop')} `)
    await expect(loop.state()).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('writing a switch replaces it atomically', () => {
  afterEach(cleanupLoops)

  for (const [name, args, file] of [
    ['full', ['stop'], 'stop'],
    ['loop-only', ['stop', '--loop'], 'stop-loop'],
  ] as const) {
    it(`leaves no temp file and replaces the ${name} switch in one step`, async () => {
      const loop = await makeLoop(ORG_ONLY)
      await loop.cli([...args, '--reason', 'first'])
      await loop.cli([...args, '--reason', 'second'])
      expect(await readdir(loop.stateDir)).toEqual([file])
      expect(await readFile(join(loop.stateDir, file), 'utf8')).toContain('"second"')
    })

    it(`keeps the ${name} switch when the replacement cannot be written`, async () => {
      const loop = await makeLoop(ORG_ONLY)
      await mkdir(loop.stateDir, { recursive: true })
      await loop.cli([...args, '--reason', 'first'])
      await chmod(loop.stateDir, 0o500)
      try {
        const failed = await loop.cli([...args, '--reason', 'second'])
        expect(failed.code).toBe(1)
      } finally {
        await chmod(loop.stateDir, 0o700)
      }
      expect(await readFile(join(loop.stateDir, file), 'utf8')).toContain('"first"')
      expect(await readdir(loop.stateDir)).toEqual([file])
    })
  }
})
