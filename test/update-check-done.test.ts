import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

describe('state update-check-done', () => {
  afterEach(cleanupLoops)

  const done = (loop: Awaited<ReturnType<typeof makeLoop>>, ...args: string[]) =>
    loop.cli(['state', 'update-check-done', ...args])

  it('removes only the checked repositories and keeps entries queued after --through', async () => {
    const loop = await makeLoop()
    await loop.seed({
      pendingUpdateChecks: [
        { repo: 'Example-Org/one', at: '2026-01-01T00:00:00Z' },
        { repo: 'example-org/two', at: '2026-01-01T00:00:00Z' },
        { repo: 'example-org/three', at: '2026-01-03T00:00:00Z' },
        { repo: 'example-org/five', at: '2026-01-02T00:00:00Z' },
        { repo: 'example-org/four' },
        'odd',
      ],
    })
    const first = await done(
      loop,
      '--repo',
      'example-org/one:npm,docker',
      '--repo',
      'example-org/three',
      '--repo',
      'example-org/four',
      '--repo',
      'example-org/five',
      '--through',
      '2026-01-02T00:00:00Z',
    )
    expect(first.stdout).toBe('{"removed": 2, "remaining": 4}\n')
    expect((await loop.state()).pendingUpdateChecks.map((e: any) => e.repo ?? e)).toEqual([
      'example-org/two',
      'example-org/three',
      'example-org/five',
      'odd',
    ])
    expect((await done(loop, '--repo', 'example-org/three')).stdout).toBe(
      '{"removed": 1, "remaining": 3}\n',
    )
  })

  it('works on an absent queue and refuses a missing repo or a bad time', async () => {
    const loop = await makeLoop()
    expect((await done(loop, '--repo', 'example-org/one')).stdout).toBe(
      '{"removed": 0, "remaining": 0}\n',
    )
    expect((await done(loop)).code).toBe(2)
    expect((await done(loop, '--repo', 'a/b', '--through', 'soon')).code).toBe(2)
  })
})
