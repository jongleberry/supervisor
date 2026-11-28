import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...real,
    lstat: async (path: string, ...rest: unknown[]) => {
      const name = String(path).split('/').pop()
      if (name === 'vanish.lock') throw Object.assign(new Error('gone'), { code: 'ENOENT' })
      if (name === 'denied.lock') throw Object.assign(new Error('denied'), { code: 'EACCES' })
      return (real.lstat as (...args: unknown[]) => unknown)(path, ...rest)
    },
  }
})

const { checkGitLocks } = await import('../src/cli/git-locks.js')

const roots: string[] = []

async function checkout(...locks: string[]) {
  const root = await mkdtemp(join(tmpdir(), 'supervisor-vanish-'))
  roots.push(root)
  await mkdir(join(root, 'r', '.git'), { recursive: true })
  for (const name of locks) await writeFile(join(root, 'r', '.git', name), '')
  return [{ owner: 'o', kind: 'user' as const, repos: '*' as const, checkoutRoot: root }]
}

describe('a lock that disappears while the checkout is scanned', () => {
  afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
  })

  it('is skipped, and the other locks are still reported', async () => {
    const scopes = await checkout('vanish.lock', 'kept.lock')
    const reports = await checkGitLocks(scopes, new Date(), async () => false, false)
    expect(reports.map((report) => report.path.split('/').pop())).toEqual(['kept.lock'])
  })

  it('does not hide other read errors', async () => {
    const scopes = await checkout('denied.lock')
    await expect(checkGitLocks(scopes, new Date(), async () => false, false)).rejects.toMatchObject(
      { code: 'EACCES' },
    )
  })
})
