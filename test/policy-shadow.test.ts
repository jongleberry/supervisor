import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { validateConfigData } from '../src/cli/config-validate.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runCli } from '../src/cli/run.js'
import { writePolicyConfig } from './helpers/mcp.js'
import { check, file, fixture, HEAD, policyDir } from './helpers/pull.js'

const EXAMPLE = fileURLToPath(new URL('../examples/config.example.json', import.meta.url))
const GUARDED_DIR = policyDir('shadow-guarded')
const WORKFLOWS = 'Workflow changes go to a person'
const DOCS = 'Docs are held unless the candidate override allows them'
const BIG = 'Big data merges unless the candidate override blocks it'
const SCRIPTS = 'Scripts merge on a seat the author can fill'
const SHADOW_DIR = policyDir('shadow')
const PULL_DIR = policyDir('pull-facts')
const SOURCE = 'Source changes merge once the reviewer bot approves'
const CANDIDATE = 'Source changes merge under the candidate rule'
const MANIFEST = 'Dependency manifests are held for a person'
const READY = { action: 'merge', headSha: HEAD } as const

let temp: string
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-shadow-'))
})
afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

async function run(dir: string, shadowRules: string[], name: string, files?: unknown[]) {
  const config = await writePolicyConfig(temp, `${name}.json`, { policy: dir, shadowRules })
  const gh = fixture({ shepherd: READY, ...(files ? { files: files as never } : {}) })
  const result = await check(gh, ['--json'], { SUPERVISOR_CONFIG: config })
  expect(result.stderr).toBe('')
  return { code: result.code, json: JSON.parse(result.stdout), config, gh }
}

describe('shadowRules', () => {
  it('reports a merge that depends on a shadow rule and does not allow it', async () => {
    const { code, json } = await run(PULL_DIR, [SOURCE], 'only')
    expect(code).toBe(1)
    expect(json.nextStep.action).toBe('shadow')
    expect(json.nextStep.rules).toEqual([SOURCE])
    expect(json.nextStep.reason).toContain(`'${SOURCE}'`)
    expect(json.policyNextStep).toEqual({ action: 'merge' })

    const config = await writePolicyConfig(temp, 'text.json', {
      policy: PULL_DIR,
      shadowRules: [SOURCE],
    })
    const text = await check(fixture({ shepherd: READY }), [], { SUPERVISOR_CONFIG: config })
    expect(text.stdout).toContain(
      `Next step: do not merge; would have merged under shadow rule '${SOURCE}'`,
    )
  })

  it('merges as before when an enforcing rule also allows the head', async () => {
    const { code, json } = await run(SHADOW_DIR, [CANDIDATE], 'enforcing')
    expect(code).toBe(0)
    expect(json.nextStep).toEqual({ action: 'merge' })
  })

  it('names every shadow rule the merge depends on', async () => {
    const { json } = await run(SHADOW_DIR, [SOURCE, CANDIDATE], 'both')
    expect(json.nextStep.action).toBe('shadow')
    expect(json.nextStep.rules).toEqual([SOURCE, CANDIDATE])
  })

  it('names only the shadow rules, not the enforcing rules beside them', async () => {
    const files = [file('src/index.ts'), file('docs/guide.md')]
    const { json } = await run(SHADOW_DIR, [SOURCE, CANDIDATE], 'mixed', files)
    expect(json.nextStep.action).toBe('shadow')
    expect(json.nextStep.rules).toEqual([SOURCE, CANDIDATE])
  })

  it('leaves a head the shadow rule would not merge to the enforcing result', async () => {
    const { code, json } = await run(SHADOW_DIR, [MANIFEST], 'held', [file('package.json')])
    expect(code).toBe(1)
    expect(json.nextStep.action).toBe('escalate')
  })

  it('never loosens a rule that holds paths for a person', async () => {
    const workflow = [file('.github/workflows/ci.yml')]
    const held = await run(GUARDED_DIR, [], 'guarded-plain', workflow)
    expect(held.json.nextStep.action).toBe('escalate')
    const shadowed = await run(GUARDED_DIR, [WORKFLOWS], 'guarded-shadow', workflow)
    expect(shadowed.code).toBe(1)
    expect(shadowed.json.nextStep.action).toBe('escalate')
  })

  it('ignores only the approval of a shadow rule, so another approving rule still merges', async () => {
    const docs = [file('docs/guide.md')]
    const { code, json } = await run(GUARDED_DIR, [DOCS], 'guarded-override', docs)
    expect(code).toBe(0)
    expect(json.nextStep).toEqual({ action: 'merge' })
  })

  it('keeps the blocking override of an approving shadow rule', async () => {
    const big = [file('big/data.ts')]
    const { code, json } = await run(GUARDED_DIR, [BIG], 'guarded-blocks', big)
    expect(code).toBe(1)
    expect(json.verdict).toBe('blocks')
    expect(json.nextStep.action).toBe('escalate')
    const plain = await run(GUARDED_DIR, [], 'guarded-blocks-plain', big)
    expect(plain.json.nextStep.action).toBe('escalate')
  })

  it('does not report a merge whose shadow rule has an author-only seat', async () => {
    const { code, json } = await run(SHADOW_DIR, [SCRIPTS], 'author-only', [file('scripts/run.ts')])
    expect(code).toBe(1)
    expect(json.nextStep.action).toBe('escalate')
  })

  it('still asks for the review a shadow-only head waits on', async () => {
    const waiting = { reviews: [] }
    const config = await writePolicyConfig(temp, 'waiting.json', {
      policy: PULL_DIR,
      shadowRules: [SOURCE],
    })
    const gh = fixture({ shepherd: READY, ...waiting })
    const { code, stdout } = await check(gh, ['--json'], { SUPERVISOR_CONFIG: config })
    expect(code).toBe(1)
    expect(JSON.parse(stdout).nextStep.action).toBe('request_review')
  })

  it('still collects the classifier results a shadow-only head waits on', async () => {
    const dir = policyDir('shadow-classify')
    const files = [file('src/index.ts'), file('lib/util.ts')]
    const { json } = await run(dir, ['Source changes merge once reviewed'], 'classify', files)
    expect(json.nextStep.action).toBe('collect_classifiers')
    expect(json.nextStep.missing).toEqual(['repo/flake_fix'])
  })

  it('is validated as unique one-line purposes', () => {
    const withRules = (value: unknown) => {
      const config = JSON.parse(readFileSync(EXAMPLE, 'utf8'))
      config.mergeAuthority.shadowRules = value
      return validateConfigData(config).valid
    }
    expect(withRules(['Docs merge once a quick review passes'])).toBe(true)
    expect(withRules(['same', 'same'])).toBe(false)
    expect(withRules([''])).toBe(false)
    expect(withRules(['two\nlines'])).toBe(false)
  })

  it('applies to a collected --input check too', async () => {
    const { config, gh } = await run(PULL_DIR, [SOURCE], 'input')
    const printed = await check(gh, ['--dir', PULL_DIR, '--print-input'])
    const inputPath = join(temp, 'facts.json')
    await writeFile(inputPath, printed.stdout)
    const out: string[] = []
    const code = await runCli(
      ['policy', 'check', '--input', inputPath, '--dir', PULL_DIR, '--json'],
      {
        env: { SUPERVISOR_CONFIG: config },
        stdout: (text) => out.push(text),
        stderr: () => undefined,
        startMcp: async () => undefined,
        runProcess: vi.fn(),
        shepherdStatus: vi.fn(),
        now: () => new Date(0),
      },
    )
    expect(code).toBe(1)
    expect(JSON.parse(out.join('')).nextStep.action).toBe('shadow')
  })
})
