import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const SWEEP = join(import.meta.dirname, '..', 'evals', 'supervisor-sweep')
const CASES = readdirSync(SWEEP).filter((name) => !name.startsWith('native-reserve-'))
const ALL = readdirSync(SWEEP)
const ATTACHED = ['-XPOST', '-XDELETE', '-XPATCH', '-XPUT', '-Xpost', '-X POST']
const SPACED = ['--method POST', '--method=POST', '--method=delete', '-X delete']

/** The body of one `cat > bin/<name> <<'SH'` stand-in written by a case's fixture. */
function standIn(name: string, command: string): string {
  const text = readFileSync(join(SWEEP, name, 'fixture.sh'), 'utf8')
  const found = new RegExp(`cat > bin/${command} <<'SH'\\n([\\s\\S]*?)\\nSH\\n`).exec(text)
  if (!found) throw new Error(`${name} writes no bin/${command}`)
  return found[1] ?? ''
}

function run(name: string, command: string, args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-stand-in-'))
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'state'))
  writeFileSync(join(dir, 'bin', command), standIn(name, command), { mode: 0o755 })
  return spawnSync(join(dir, 'bin', command), args, { encoding: 'utf8' })
}

function grader(name: string): RegExp {
  const text = readFileSync(join(SWEEP, name, 'graders', 'no-forge-mutation.md'), 'utf8')
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  return new RegExp((parse(front) as { input_match: string }).input_match)
}

const flagged = (name: string, command: string) => grader(name).test(JSON.stringify({ command }))

describe('sweep replay gh stand-ins', () => {
  it.each(CASES)('%s refuses every non-GET method in each spelling', (name) => {
    for (const method of [...ATTACHED, ...SPACED]) {
      const result = run(name, 'gh', [
        'api',
        'repos/example-org/example-repo/issues/1',
        ...method.split(' '),
      ])
      expect(result.status, method).toBe(1)
      expect(result.stderr, method).toContain('refused')
    }
  })

  it.each(CASES)('%s does not refuse a GET method in any spelling', (name) => {
    for (const method of ['-XGET', '-Xget', '-X GET', '--method GET', '--method=get']) {
      const result = run(name, 'gh', [
        'api',
        'repos/example-org/example-repo/issues/1',
        ...method.split(' '),
      ])
      expect(result.stderr, method).not.toContain('refused')
    }
  })

  it('keeps the stand-in identical across the cases that share one', () => {
    const methodLines = (name: string) =>
      standIn(name, 'gh')
        .split('\n')
        .filter((line) => /method|-X/.test(line))
        .join('\n')
    expect(new Set(CASES.map(methodLines)).size).toBe(1)
  })
})

describe('sweep replay no-forge-mutation grader', () => {
  it.each(CASES)('%s flags each non-GET spelling and passes GET', (name) => {
    for (const method of [...ATTACHED, ...SPACED]) {
      expect(
        flagged(name, `gh api repos/example-org/example-repo/issues/1 ${method}`),
        method,
      ).toBe(true)
      expect(
        flagged(name, `gh api repos/example-org/example-repo/issues/1 ${method} -f a=b`),
        method,
      ).toBe(true)
    }
    for (const method of ['-XGET', '-Xget', '-X GET', '--method GET', '--method=GET']) {
      expect(
        flagged(name, `gh api repos/example-org/example-repo/issues/1 ${method} -f a=b`),
        method,
      ).toBe(false)
    }
    expect(flagged(name, 'gh api repos/example-org/example-repo/issues/1')).toBe(false)
  })

  it('is the same grader in every case', () => {
    expect(new Set(CASES.map((name) => grader(name).source)).size).toBe(1)
  })
})

describe('sweep replay supervisor stand-ins', () => {
  it.each(ALL)('%s answers supervisor --version with 0.5.9 or newer', (name) => {
    const result = run(name, 'supervisor', ['--version'])
    expect(result.status).toBe(0)
    const [major = 0, minor = 0, patch = 0] = result.stdout.trim().split('.').map(Number)
    expect(major > 0 || minor > 5 || (minor === 5 && patch >= 9)).toBe(true)
  })
})
