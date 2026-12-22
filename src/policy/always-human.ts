import { SINGLE_CLASSIFIER } from './classify-find.js'
import { PINNED_ACTIONS_FACT } from './condition-validate.js'
import { matchesRulePaths } from './glob.js'
import {
  PolicyLoadError,
  type ClaudeAction,
  type ConditionExpr,
  type PolicyFile,
  type PolicyRule,
  type SeatSet,
} from './types.js'

/**
 * One class of path that must always go to a person. Two globs cannot be compared directly, so a
 * requirement lists sample paths, and it is met when an always-human rule matches every sample.
 */
export interface AlwaysHumanRequirement {
  name: string
  samples: readonly string[]
}

/**
 * An example list of what a supervisor policy might be required to send to a person: CI workflow
 * definitions, release and signing paths, and the files that decide what may merge. Nothing
 * requires it by default; the eval and the tests pass it explicitly, and an installation lists its
 * own in `mergeAuthority.requiredAlwaysHuman`.
 */
export const EXAMPLE_ALWAYS_HUMAN: readonly AlwaysHumanRequirement[] = [
  { name: 'CI workflow definitions', samples: ['.github/workflows/ci.yml'] },
  { name: 'release paths', samples: ['release/publish.sh'] },
  { name: 'signing paths', samples: ['signing/sign.sh'] },
  {
    name: 'policy files',
    samples: [
      '.supervisor/approvals.yml',
      '.supervisor/approvals.yaml',
      'packages/example/.supervisor/approvals.yml',
      '.claude/approvals.yml',
      '.claude/approvals.yaml',
      'packages/example/.claude/approvals.yml',
    ],
  },
  {
    name: 'classifier definitions',
    samples: [
      '.claude/classifiers/example/def.yml',
      '.claude/classifiers/example/prompt.md',
      'packages/example/.claude/classifiers/example/def.yml',
    ],
  },
]

/**
 * The one classifier a policy names for a pull request. It folds every criterion, among them that
 * a workflow diff only bumps SHA-pinned actions, and answers `merge` only when none of them needs
 * a person. Its `merge` outcome may open an always-human rule that covers only workflow paths.
 */
export const MERGE_CLASSIFIER = `repo/${SINGLE_CLASSIFIER}`

/**
 * Whether a condition cannot hold unless `repo/classify = merge`: it is that comparison, or an AND
 * with it as a term. A missing, incomplete or other result never satisfies it.
 */
function requiresMergeOutcome(expr: ConditionExpr): boolean {
  if (expr.kind === 'logical') return expr.op === 'AND' && expr.items.some(requiresMergeOutcome)
  return (
    expr.kind === 'comparison' &&
    expr.lhs.kind === 'classifier' &&
    expr.lhs.call.name === MERGE_CLASSIFIER &&
    // An output selector would compare a declared output, not the classifier's answer. A pinned
    // version (`@N`) is safe to accept: the classifier runner gives a versioned call no result, so
    // the override never holds.
    expr.lhs.call.output === undefined &&
    expr.op === '=' &&
    expr.rhs.kind === 'string' &&
    expr.rhs.value === 'merge'
  )
}

/**
 * Whether a condition cannot hold unless the diff only moves pinned workflow actions: it is
 * `pr/pinned_actions_only = true`, or an AND with it as a term. Code decides this fact, not a model.
 */
function requiresPinnedActions(expr: ConditionExpr): boolean {
  if (expr.kind === 'logical') return expr.op === 'AND' && expr.items.some(requiresPinnedActions)
  return (
    expr.kind === 'comparison' &&
    expr.lhs.kind === 'fact' &&
    expr.lhs.name === PINNED_ACTIONS_FACT &&
    expr.rhs.kind === 'string' &&
    expr.rhs.value === 'true'
  )
}

/** Whether every path a rule covers is under `.github/workflows/` or `.github/actions/`. */
function onlyWorkflowPaths(paths: readonly string[]): boolean {
  const positive = paths.filter((pattern) => !pattern.startsWith('!'))
  return (
    positive.length > 0 &&
    positive.every((pattern) => /^\.github\/(workflows|actions)\//.test(pattern))
  )
}

/** A seat that only a person can fill: it names someone, and nobody it names is a bot. */
function isHumanSeat(seat: SeatSet): boolean {
  const named = seat.from.filter((who) => !who.startsWith('!'))
  return seat.count > 0 && named.length > 0 && named.every((who) => !who.startsWith('bot:'))
}

/** A verdict that goes to a person: it blocks, or it comments and asks for a human seat. */
function asksAPerson(claude: ClaudeAction, seats: SeatSet[]): boolean {
  return claude === 'blocks' || (claude === 'comments' && seats.some(isHumanSeat))
}

/**
 * An always-human rule holds in every repository and always goes to a person: it is enforced,
 * marked `nested: inherit`, has no `if`, and its verdict, alone and under each override, blocks
 * or comments with a human seat. A rule that comments with no seat, or with only a bot's, asks
 * nobody. One exception is an override gated on `pr/pinned_actions_only = true`, a fact code reads
 * from the diff, and it must keep a seat, since the fact does not show that the new commit is safe. The other is an override gated on `repo/classify = merge`, the single
 * classifier, which answers merge only when every criterion passes (for a workflow diff, that
 * every change is a SHA-pinned `uses:` ref or an existing dependency's version update): it may
 * approve, and only when that classifier answers merge, so a missing or errored result leaves
 * the rule's verdict. Both count only on a rule whose paths are all workflow paths, so they never
 * open payments, signing or release paths.
 */
export function isAlwaysHumanRule(rule: PolicyRule): boolean {
  const { verdict } = rule
  return (
    rule.mode === 'enforce' &&
    rule.nested === 'inherit' &&
    rule.if.kind === 'literal' &&
    rule.if.value &&
    verdict !== undefined &&
    asksAPerson(verdict.claude, verdict.seats) &&
    rule.override.every(
      (override) =>
        (onlyWorkflowPaths(rule.paths) &&
          (requiresMergeOutcome(override.if) ||
            (requiresPinnedActions(override.if) &&
              (override.verdict?.seats ?? verdict.seats).some((seat) => seat.count > 0)))) ||
        asksAPerson(
          override.verdict?.claude ?? verdict.claude,
          override.verdict?.seats ?? verdict.seats,
        ),
    )
  )
}

/**
 * Refuses a supervisor policy whose root file lacks an always-human rule for any required path.
 * `root` is the policy file at the top of the supervisor policy directory, if there is one.
 */
export function assertAlwaysHumanRules(
  root: PolicyFile,
  file: string,
  required: readonly AlwaysHumanRequirement[],
): void {
  const rules = root.rules.filter(isAlwaysHumanRule)
  const errors = required.flatMap((requirement) => {
    const missing = requirement.samples.filter(
      (sample) => !rules.some((rule) => matchesRulePaths(sample, rule.paths)),
    )
    if (missing.length === 0) return []
    const message = `Supervisor policy must send ${requirement.name} to a person: no rule with 'nested: inherit', no 'if' and a verdict that blocks or asks for a human seat matches ${missing.map((sample) => `'${sample}'`).join(', ')}`
    return [{ file, path: 'rules', message }]
  })
  if (errors.length > 0) throw new PolicyLoadError(errors)
}
