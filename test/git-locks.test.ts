import { chmod, mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupLoops, makeLoop } from './helpers/loop.js'

const NOW = new Date('2026-06-01T12:00:00Z')
const roots: string[] = []

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'supervisor-locks-'))
  roots.push(root)
  const lock = async (repo: string, name: string, content: string, ageSeconds: number) => {
    const dir = join(root, repo, '.git')
    await mkdir(dir, { recursive: true })
    const path = join(dir, name)
    await writeFile(path, content)
    const when = new Date(NOW.getTime() - ageSeconds * 1000)
    await utimes(path, when, when)
    return path
  }
  const scope = (extra: Record<string, unknown>) => ({
    owner: 'example-org',
    kind: 'org',
    repos: '*',
    checkoutRoot: root,
    ...extra,
  })
  return { root, lock, scope }
}

const now = () => NOW
const noGit = { gitProcessRunning: async () => false }
const GIT_RUNNING = { gitProcessRunning: async () => true }

describe('supervisor git-locks', () => {
  afterEach(async () => {
    await cleanupLoops()
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
  })

  it('lists locks in selected checkouts and removes only the safe ones', async () => {
    const { root, lock, scope } = await setup()
    const empty = await lock('a', 'config.lock', '', 61)
    const young = await lock('a', 'shallow.lock', '', -30)
    const old = await lock('a', 'index.lock', 'x', 601)
    const fresh = await lock('a', 'HEAD.lock', 'x', 599)
    await chmod(fresh, 0o444)
    await lock('a', 'notalock', 'x', 9999)
    await mkdir(join(root, 'a', '.git', 'dir.lock'))
    await lock('skip', 'config.lock', '', 9999)
    await lock('unlisted', 'config.lock', '', 9999)
    await mkdir(join(root, 'notgit'))
    await writeFile(join(root, 'afile'), '')
    const loop = await makeLoop({
      scopes: [
        scope({ repos: ['A', 'skip', 'gone', 'notgit'], excludedRepos: ['SKIP'] }),
        scope({ checkoutRoot: join(root, 'missing') }),
        { owner: 'other', kind: 'user', repos: '*' },
      ],
    })

    const report = await loop.cli(['git-locks', '--json'], undefined, now, noGit)
    expect(report.code).toBe(0)
    const { locks } = JSON.parse(report.stdout)
    expect(locks).toEqual([
      {
        repo: 'example-org/a',
        path: join(root, 'a', '.git', 'HEAD.lock'),
        size: 1,
        mtime: '2026-06-01T11:50:01.000Z',
        mode: '0444',
        ageSeconds: 599,
        gitProcess: false,
        removable: false,
        removed: false,
      },
      expect.objectContaining({ path: empty, size: 0, removable: true, removed: false }),
      expect.objectContaining({ path: old, ageSeconds: 601, removable: true, removed: false }),
      expect.objectContaining({ path: young, ageSeconds: 0, removable: false, removed: false }),
    ])
    expect(await readdir(join(root, 'a', '.git'))).toContain('config.lock')

    const removed = await loop.cli(['git-locks', '--remove-safe', '--json'], undefined, now, noGit)
    expect(JSON.parse(removed.stdout).locks.map((l: any) => [l.path, l.removed])).toEqual([
      [fresh, false],
      [empty, true],
      [old, true],
      [young, false],
    ])
    expect((await readdir(join(root, 'a', '.git'))).sort()).toEqual([
      'HEAD.lock',
      'dir.lock',
      'notalock',
      'shallow.lock',
    ])
  })

  it('removes nothing while a git process is working in the repository', async () => {
    const { lock, scope } = await setup()
    const path = await lock('a', 'config.lock', '', 9999)
    const loop = await makeLoop({ scopes: [scope({})] })
    const result = await loop.cli(['git-locks', '--remove-safe'], undefined, now, GIT_RUNNING)
    expect(result).toEqual({
      code: 0,
      stdout: `kept ${path}: 0 bytes, 9999s old (2026-06-01T09:13:21.000Z), git process active\n`,
      stderr: '',
    })
    expect((await loop.cli(['git-locks', '--json'], undefined, now, GIT_RUNNING)).stdout).toContain(
      '"gitProcess": true',
    )
  })

  it('never deletes in a checkout that a report-mode scope selects', async () => {
    const { lock, scope } = await setup()
    const path = await lock('a', 'config.lock', '', 61)
    const other = await lock('b', 'config.lock', '', 61)
    const loop = await makeLoop({
      scopes: [
        scope({ repos: ['a'], mode: 'report' }),
        scope({ mode: 'enforce' }),
        scope({ repos: ['a'] }),
      ],
    })
    const result = await loop.cli(['git-locks', '--remove-safe', '--json'], undefined, now, noGit)
    expect(
      JSON.parse(result.stdout).locks.map((l: any) => [l.path, l.removable, l.removed]),
    ).toEqual([
      [path, true, false],
      [other, true, true],
    ])
    expect(await readdir(join(path, '..'))).toEqual(['config.lock'])
  })

  it('prints human lines using the default process check on a fake proc root', async () => {
    const { root, lock, scope } = await setup()
    const path = await lock('a', 'config.lock', '', 61)
    const loop = await makeLoop({ scopes: [scope({})] })
    const procRoot = join(root, 'proc')
    await mkdir(join(procRoot, '42'), { recursive: true })
    await writeFile(join(procRoot, '42', 'comm'), 'git\n')
    const line = (state: string) =>
      `${state} ${path}: 0 bytes, 61s old (2026-06-01T11:58:59.000Z)\n`
    const extra = { procRoot }

    await symlink(join(root, 'elsewhere'), join(procRoot, '42', 'cwd'))
    const listed = await loop.cli(['git-locks'], undefined, now, extra)
    expect(listed.stdout).toBe(line('removable'))
    await rm(join(procRoot, '42', 'cwd'))
    await symlink(join(root, 'a'), join(procRoot, '42', 'cwd'))
    expect((await loop.cli(['git-locks', '--remove-safe'], undefined, now, extra)).stdout).toBe(
      line('kept').replace('\n', ', git process active\n'),
    )
    await rm(join(procRoot, '42'), { recursive: true })
    const removed = await loop.cli(['git-locks', '--remove-safe'], undefined, now, extra)
    expect(removed.stdout).toBe(line('removed'))
    expect((await loop.cli(['git-locks'], undefined, now, extra)).stdout).toBe('')
  })

  it('prints help, rejects bad options, and reports config and read errors', async () => {
    const { root, scope } = await setup()
    const loop = await makeLoop({ scopes: [scope({})] })
    expect((await loop.cli(['git-locks', '-h'])).stdout).toMatch(/^Usage: supervisor git-locks/)
    expect((await loop.cli(['--help'])).stdout).toContain('  git-locks ')
    const bad = await loop.cli(['git-locks', '--nope'])
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain('supervisor git-locks:')
    loop.env.SUPERVISOR_CONFIG = join(root, 'missing.json')
    expect((await loop.cli(['git-locks'])).code).toBe(1)

    const unreadable = await makeLoop({ scopes: [scope({ checkoutRoot: join(root, 'file') })] })
    await writeFile(join(root, 'file'), '')
    const result = await unreadable.cli(['git-locks'], undefined, now, noGit)
    expect(result.code).toBe(1)
    expect(result.stderr).toMatch(/ENOTDIR/)
  })
})
