import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop, NOW } from './helpers/loop.js'

describe('supervisor state watch ack and remove', () => {
  afterEach(cleanupLoops)

  async function seeded() {
    const loop = await makeLoop()
    await loop.seed({ watches: [{ id: 'w1', prs: [] }, { id: 'w2', prs: [] }, 'junk'] })
    return loop
  }

  it('refuses to acknowledge an unknown watch id', async () => {
    const loop = await seeded()
    expect((await loop.cli(['state', 'watch', 'ack', '--id', 'nope'])).stderr).toBe(
      "watch ack: no watch 'nope'\n",
    )
  })

  it('acknowledges a watch by id', async () => {
    const loop = await seeded()
    await loop.cli(['state', 'watch', 'ack', '--id', 'w2'])
    expect((await loop.state()).watches[1]).toEqual({ id: 'w2', prs: [], ackedAt: NOW })
  })

  it('removes a watch by id and prints the remaining watches', async () => {
    const loop = await seeded()
    await loop.cli(['state', 'watch', 'ack', '--id', 'w2'])
    const removed = await loop.cli(['state', 'watch', 'remove', '--id', 'w1'])
    expect(removed.stdout).toBe(`[{"id": "w2", "prs": [], "ackedAt": "${NOW}"}, "junk"]\n`)
  })

  it('exits 2 when ack or remove names no watch', async () => {
    const loop = await seeded()
    for (const action of ['ack', 'remove']) {
      const refused = await loop.cli(['state', 'watch', action])
      expect(refused).toMatchObject({ code: 2, stdout: '' })
      expect(refused.stderr).toContain('--id is required')
    }
  })

  it('exits 2 for a missing or unknown watch subcommand', async () => {
    const loop = await seeded()
    expect((await loop.cli(['state', 'watch'])).code).toBe(2)
    expect((await loop.cli(['state', 'watch', 'pause'])).code).toBe(2)
  })

  it('exits 2 for an extra argument to watch list', async () => {
    const loop = await seeded()
    expect((await loop.cli(['state', 'watch', 'list', 'extra'])).code).toBe(2)
  })
})
