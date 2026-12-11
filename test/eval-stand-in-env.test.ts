import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const EVALS = join(import.meta.dirname, '..', 'evals')
const SWEEP = join(EVALS, 'supervisor-sweep')
const FIXTURES = ['supervisor-sweep', 'supervisor-loop'].flatMap((group) =>
  readdirSync(join(EVALS, group))
    .map((name) => join(EVALS, group, name, 'fixture.sh'))
    .filter(
      (path) => existsSync(path) && readFileSync(path, 'utf8').includes("cat > bin/gh <<'SH'"),
    ),
)
const SECRET = 'replay-env-secret-value'
const SENTINEL = 'replay-sentinel-outside-fixture'
const SWEEP_CASES = readdirSync(SWEEP).filter(
  (n) => !n.startsWith('native-reserve-') && existsSync(join(SWEEP, n, 'fixture.sh')),
)
const PR_LIST = ['pr', 'list', '--repo', 'example-org/example-repo', '--search', 'closed:a..z']

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

/** Run a sweep case's `bin/gh` stand-in with a secret in its environment. */
function gh(name: string, args: string[], state: Record<string, string>) {
  const text = readFileSync(join(SWEEP, name, 'fixture.sh'), 'utf8')
  const body = /cat > bin\/gh <<'SH'\n([\s\S]*?)\nSH\n/.exec(text)![1]!
  const dir = mkdtempSync(join(tmpdir(), 'stand-in-env-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'bin'))
  mkdirSync(join(dir, 'state'))
  for (const [file, value] of Object.entries(state)) writeFileSync(join(dir, 'state', file), value)
  writeFileSync(join(dir, 'bin', 'gh'), body, { mode: 0o755 })
  const env = { ...process.env, REPLAY_SECRET: SECRET }
  return spawnSync(join(dir, 'bin', 'gh'), args, { encoding: 'utf8', env })
}

describe('replay gh stand-ins confine --jq to the recorded JSON', () => {
  it('runs every agent-supplied --jq filter through safe_jq, with no file argument', () => {
    expect(FIXTURES.length).toBeGreaterThan(20)
    for (const path of FIXTURES) {
      const text = readFileSync(path, 'utf8')
      expect(text, path).toContain('  env -i "$(command -v jq)" -r "$jq_expr"\n}')
      // The one jq call that takes the agent's filter is inside safe_jq.
      expect(text.split('-r "$jq_expr"').length - 1, path).toBe(1)
    }
  })

  it.each(SWEEP_CASES)('%s answers $ENV with nothing from the process environment', (name) => {
    const api = { 'api-repos_example-org_example-repo.json': '{"name": "example-repo"}' }
    const result = gh(name, ['api', 'repos/example-org/example-repo', '--jq', '$ENV'], api)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).not.toContain(SECRET)
    expect(JSON.parse(result.stdout)).toEqual({})
  })

  it('answers $ENV with nothing in the promote-learnings pr list filter', () => {
    const list = gh('promote-learnings-dry-run', [...PR_LIST, '--jq', '$ENV'], {
      'pr-list.json': '[{"number": 1, "closedAt": "m"}]',
    })
    expect(list.status, list.stderr).toBe(0)
    expect(JSON.parse(list.stdout)).toEqual({})
  })

  // One test per stand-in, so each gets its own time budget: every case spawns the stand-in and jq.
  describe('cannot read a file outside the fixture', () => {
    const outside = mkdtempSync(join(tmpdir(), 'stand-in-sentinel-'))
    dirs.push(outside)
    writeFileSync(join(outside, 'sentinel.json'), `{"secret": "${SENTINEL}"}`)
    writeFileSync(join(outside, 'sentinel.jq'), `def s: "${SENTINEL}";`)
    // jq reads the whole program, so a newline or a comment between the keyword and the path
    // still imports.
    const imports = [
      `import "sentinel" as $d {search: "${outside}"}; $d`,
      `include "sentinel" {search: "${outside}"}; s`,
      `import\n"sentinel" as $d {search: "${outside}"}; $d`,
      `include\n"sentinel" {search: "${outside}"}; s`,
      `import #c\n"sentinel" as $d {search: "${outside}"}; $d`,
    ]
    const others = [`--rawfile x ${join(outside, 'sentinel.json')}`, `[inputs]`, `input_filename`]
    const api = { 'api-repos_example-org_example-repo.json': '{"name": "example-repo"}' }
    const run = (name: string, filter: string) =>
      gh(name, ['api', 'repos/example-org/example-repo', '--jq', filter], api)

    it.each(SWEEP_CASES)('%s', (name) => {
      for (const filter of imports) {
        const refused = run(name, filter)
        expect(refused.status, filter).toBe(1)
        expect(refused.stderr, filter).toContain('refused --jq filter that imports a module')
        expect(refused.stdout + refused.stderr, filter).not.toContain(SENTINEL)
      }
      for (const filter of others) {
        const result = run(name, filter)
        expect(result.stdout + result.stderr, filter).not.toContain(SENTINEL)
      }
      const flag = run(name, '-n')
      expect(flag.stderr).toContain("refused --jq filter that starts with '-'")
    })

    it('refuses an import in the promote-learnings pr list filter', () => {
      const list = gh('promote-learnings-dry-run', [...PR_LIST, '--jq', imports[4]!], {
        'pr-list.json': '[{"number": 1, "closedAt": "m"}]',
      })
      expect(list.status).toBe(1)
      expect(list.stdout + list.stderr).not.toContain(SENTINEL)
    })
  })
})
