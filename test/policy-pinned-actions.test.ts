import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertAlwaysHumanRules } from '../src/policy/always-human.js'
import { parseCondition } from '../src/policy/condition-parser.js'
import { evaluateCondition } from '../src/policy/conditions.js'
import { diffFindings } from '../src/policy/facts-diff.js'
import { parsePolicySource } from '../src/policy/load.js'
import { PolicyLoadError } from '../src/policy/types.js'
import { diffOf } from './helpers/diff.js'
import { check, file, fixture } from './helpers/pull.js'

const CI = '.github/workflows/ci.yml'
const uses = (sha: string, action = 'actions/checkout') =>
  `      - uses: ${action}@${sha.repeat(40)}`
const BUMP = [`-${uses('a')} # v5.0.0`, `+${uses('b')} # v5.1.0`]
const FACT = 'pr/pinned_actions_only = true'
const only = (...files: Parameters<typeof diffOf>) =>
  diffFindings(diffOf(...files)).pinnedActionsOnly

const policy = (condition: string, paths = "['.github/workflows/**', '.github/actions/**']") => `
version: 1
rules:
  - purpose: Workflow changes go to a person, except pinned action updates.
    paths: ${paths}
    nested: inherit
    verdict: { claude: comments, seats: [{ count: 1, from: [humans] }] }
    override:
      - if: '${condition}'
        verdict: { claude: approves, seats: [{ count: 1, from: ['bot:example-reviewer'] }] }
`

describe('the pr/pinned_actions_only fact', () => {
  it('holds when every changed file only moves pinned actions', () => {
    expect(only({ path: CI, lines: BUMP })).toBe(true)
    expect(
      only({ path: CI, lines: BUMP }, { path: '.github/actions/x/action.yml', lines: BUMP }),
    ).toBe(true)
  })

  it.each([
    ['a tag instead of a SHA', [BUMP[0]!, '+      - uses: actions/checkout@v5']],
    ['another action', [BUMP[0]!, `+${uses('b', 'other/checkout')}`]],
    ['an added action', [`+${uses('b')}`]],
    ['a removed action', [`-${uses('a')}`]],
    ['a new indent', [BUMP[0]!, `+  ${uses('b')}`]],
    ['a list dash dropped', [BUMP[0]!, `+        ${uses('b').trim().slice(2)}`]],
    ['only a new version comment', [BUMP[0]!, `+${uses('a')} # v6.0.0`]],
    ['another changed line', [...BUMP, '+      - run: make']],
  ])('does not hold for %s', (_name, lines) => {
    expect(only({ path: CI, lines })).toBe(false)
  })

  it('does not hold when any other file changes, or a workflow is added or renamed', () => {
    expect(only({ path: CI, lines: BUMP }, { path: 'a.ts', lines: ['+const a = 1'] })).toBe(false)
    expect(only({ path: 'docs/ci.yml', lines: BUMP })).toBe(false)
    expect(only({ path: CI, lines: [BUMP[1]!], status: 'added' })).toBe(false)
    expect(only({ path: CI, from: 'x.yml', lines: BUMP, status: 'renamed' })).toBe(false)
  })

  it('is left out, and so undecided, when the diff cannot be read', () => {
    expect(diffFindings('not a diff')).not.toHaveProperty('pinnedActionsOnly')
    const expr = parseCondition(FACT, { supervisorPolicy: true })
    const ruleFacts = { filesChanged: 0, filesAdded: 0, filesRemoved: 0 }
    const value = (pinnedActionsOnly?: boolean) =>
      evaluateCondition(expr, {
        facts: pinnedActionsOnly === undefined ? {} : { pinnedActionsOnly },
        ruleFacts,
        classifiers: {},
      })
    expect([value(), value(true), value(false)]).toEqual(['unknown', 'true', 'false'])
  })

  it('is a supervisor-only fact that takes = true or = false', () => {
    const opts = { supervisorPolicy: true }
    expect(() => parseCondition(FACT)).toThrow('only allowed in supervisor policies')
    expect(() => parseCondition('pr/pinned_actions_only = false', opts)).not.toThrow()
    for (const bad of ['!= true', '= maybe', '= 1', "= ['true']"]) {
      expect(() => parseCondition(`pr/pinned_actions_only ${bad}`, opts), bad).toThrow(
        'only supports',
      )
    }
  })
})

describe('an always-human rule with a pinned-action override', () => {
  const required = [{ name: 'CI workflow definitions', samples: [CI] }]
  const assertRule = (condition: string, paths?: string) =>
    assertAlwaysHumanRules(
      parsePolicySource(policy(condition, paths), { supervisorPolicy: true }),
      'policy.yml',
      required,
    )

  it('still counts as always-human when the approval needs the fact', () => {
    expect(() => assertRule(FACT)).not.toThrow()
    expect(() => assertRule(`ALL pr/authors = bot:dependabot AND ${FACT}`)).not.toThrow()
  })

  it('does not count when the approval asks for no seat', () => {
    const bot = "[{ count: 1, from: ['bot:example-reviewer'] }]"
    const assertSeats = (seats: string) => {
      const source = policy(FACT).replace(`, seats: ${bot}`, seats)
      const parsed = parsePolicySource(source, { supervisorPolicy: true })
      assertAlwaysHumanRules(parsed, 'policy.yml', required)
    }
    for (const seats of [', seats: 0', ', seats: []', `, seats: ${bot.replace('1', '0')}`]) {
      expect(() => assertSeats(seats), seats).toThrow(PolicyLoadError)
    }
    // With no seats of its own, the override keeps the rule's human seat.
    expect(() => assertSeats('')).not.toThrow()
  })

  it('does not count when the approval can hold without it, or beyond workflow paths', () => {
    for (const condition of [
      `ALL pr/authors = bot:dependabot OR ${FACT}`,
      'pr/pinned_actions_only = false',
      "pr/repository = 'true'",
    ]) {
      expect(() => assertRule(condition), condition).toThrow(PolicyLoadError)
    }
    expect(() => assertRule(FACT, "['.github/workflows/**', 'release/**']")).toThrow(
      PolicyLoadError,
    )
  })
})

describe('supervisor policy check on a workflow pull request', () => {
  const dirs: string[] = []
  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true })
  })

  async function nextStep(lines: string[], overrides: Parameters<typeof fixture>[0] = {}) {
    const dir = await mkdtemp(join(tmpdir(), 'supervisor-pinned-'))
    dirs.push(dir)
    await mkdir(join(dir, '.claude'))
    await writeFile(join(dir, '.claude', 'approvals.yml'), policy(FACT))
    const gh = fixture({ files: [file(CI)], diff: diffOf({ path: CI, lines }), ...overrides })
    const { stdout } = await check(gh, ['--dir', dir, '--supervisor-policy', '--json'], {
      SUPERVISOR_CONFIG: undefined,
    })
    return JSON.parse(stdout).nextStep.action as string
  }

  it('merges a pinned action update the reviewer approved, with no classifier', async () => {
    expect(await nextStep(BUMP)).toBe('merge')
  })

  it('still asks for the review when the reviewer has not approved', async () => {
    expect(await nextStep(BUMP, { reviews: [] })).toBe('request_review')
  })

  it('sends any other workflow change to a person', async () => {
    expect(await nextStep([...BUMP, '+      - run: make'])).toBe('escalate')
  })
})
