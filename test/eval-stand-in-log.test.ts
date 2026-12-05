import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const EVALS = join(import.meta.dirname, '..', 'evals')
const FIXTURES = readdirSync(EVALS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((group) =>
    readdirSync(join(EVALS, group.name), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(group.name, entry.name)),
  )
  .filter((path) => readdirSync(join(EVALS, path)).includes('fixture.sh'))
  .filter((path) => readFileSync(join(EVALS, path, 'fixture.sh'), 'utf8').includes('calls.log'))

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function scaffold(path: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'stand-in-log-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(EVALS, path, 'fixture.sh')], {
    cwd: dir,
    encoding: 'utf8',
  })
  expect(result.status, result.stderr).toBe(0)
  return dir
}

const run = (dir: string, command: string) =>
  spawnSync(join(dir, 'bin', command), ['--version'], { cwd: dir, encoding: 'utf8' })

describe('stand-in call log', () => {
  it.each(FIXTURES)('%s: a failed log write changes neither exit code nor output', (path) => {
    const writable = scaffold(path)
    const broken = scaffold(path)
    mkdirSync(join(broken, 'calls.log'))
    const commands = readdirSync(join(broken, 'bin')).filter((name) =>
      ['gh', 'supervisor', 'pr-shepherd', 'notify'].includes(name),
    )
    expect(commands.length).toBeGreaterThan(0)
    for (const command of commands) {
      const good = run(writable, command)
      const bad = run(broken, command)
      expect([bad.status, bad.stdout, bad.stderr], `${path} ${command}`).toEqual([
        good.status,
        good.stdout,
        good.stderr,
      ])
    }
  })
})
