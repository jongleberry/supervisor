import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect } from 'vitest'
import { parse } from 'yaml'

export const SWEEP = 'supervisor-sweep'
export const REPO = 'example-org/example-repo'
const EVALS = join(import.meta.dirname, '..', '..', 'evals')

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

export function scaffold(group: string, name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'replay-case-'))
  dirs.push(dir)
  const result = spawnSync('bash', [join(EVALS, group, name, 'fixture.sh')], {
    cwd: dir,
    encoding: 'utf8',
  })
  expect(result.status, result.stderr).toBe(0)
  return dir
}

export const stand = (dir: string, command: string, args: string[]) =>
  spawnSync(join(dir, 'bin', command), args, { cwd: dir, encoding: 'utf8' })

function grader(group: string, name: string, file: string): RegExp {
  const text = readFileSync(join(EVALS, group, name, 'graders', `${file}.md`), 'utf8')
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  return new RegExp((parse(front) as { input_match: string }).input_match)
}

export const flagged = (group: string, name: string, file: string, command: string) =>
  grader(group, name, file).test(JSON.stringify({ command }))
