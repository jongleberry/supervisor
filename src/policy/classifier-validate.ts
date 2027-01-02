import type { ClassifierDef, ClassifierOutput } from '../diffcheck/types.js'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { loadClassifierDef } from './classifier-def.js'
import { definitionConflict } from './classify-conflict.js'
import { findClassifiers } from './classify-find.js'
import {
  PolicyLoadError,
  type ComparisonOp,
  type ConditionExpr,
  type ConditionRhs,
  type PolicyFile,
  type PolicyValidationError,
} from './types.js'

type Comparison = Extract<ConditionExpr, { kind: 'comparison' }>

const ORDER_OPS = new Set<ComparisonOp>(['<', '<=', '>', '>='])
const NO_RESULT = new Set(['error', 'incomplete'])

/** Why a comparison against one output is not allowed or can never hold, if it is not. */
function outputProblem(
  output: ClassifierOutput,
  op: ComparisonOp,
  rhs: ConditionRhs,
): string | undefined {
  if (rhs.kind === 'fact') return 'A classifier output cannot be compared to a fact'
  if (output.type === 'criteria' && ORDER_OPS.has(op)) {
    return `Operator '${op}' is not valid for a criteria output`
  }
  const words = rhs.kind === 'list' ? rhs.items : [String(rhs.value)]
  if (output.type !== 'numeric') {
    const unknown = words.find((word) => !output.values.includes(word))
    return unknown === undefined ? undefined : `'${unknown}' is not one of its values`
  }
  const numbers = words.map(Number)
  if (numbers.some((n) => !Number.isInteger(n))) {
    return 'A numeric output is compared to a whole number'
  }
  const [low, high] = [Math.min(...numbers), Math.max(...numbers)]
  const never =
    (op === '=' && (high < output.min || low > output.max)) ||
    (op === '<' && low <= output.min) ||
    (op === '<=' && low < output.min) ||
    (op === '>' && high >= output.max) ||
    (op === '>=' && high > output.max)
  return never ? `Nothing from ${output.min} to ${output.max} can satisfy '${op}' here` : undefined
}

/** Why a comparison on a `repo/<name>` classifier does not fit its definition, if it does not. */
function comparisonProblem(
  def: ClassifierDef,
  output: string | undefined,
  op: ComparisonOp,
  rhs: ConditionRhs,
): string | undefined {
  if (rhs.kind === 'string' && NO_RESULT.has(rhs.value)) return undefined
  if (output === 'severity') return undefined
  const names = Object.keys(def.outputs)
  if (output === undefined && names.length > 1) {
    return `It has outputs ${names.join(', ')}: name one, as in .${names[0]}`
  }
  const chosen = output ?? names[0]!
  const selected = def.outputs[chosen]
  if (!selected) return `It has no output '${chosen}'; its outputs are ${names.join(', ')}`
  return outputProblem(selected, op, rhs)
}

function comparisons(expr: ConditionExpr): Comparison[] {
  if (expr.kind === 'literal') return []
  return expr.kind === 'logical' ? expr.items.flatMap(comparisons) : [expr]
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw err
  }
}

/**
 * Refuses a policy that names a `repo/<name>` classifier whose `.claude/classifiers/<name>/` folder
 * is missing, as Claude Approvals does, and one that reads a classifier with an output name,
 * operator or value that its `def.yml` cannot give. A definition that is itself invalid, and a call
 * with a version or inputs, are left to `policy classify`, which reports them.
 */
export async function validateClassifiers(
  policies: PolicyFile[],
  rootOf: (policy: PolicyFile) => string,
): Promise<void> {
  const errors: PolicyValidationError[] = []
  const defs = new Map<string, ClassifierDef>()
  for (const found of findClassifiers(policies, rootOf)) {
    const { name, classifiers, error } = found
    const conflict = await definitionConflict(found)
    if (conflict) errors.push({ file: join(classifiers, name), path: '$', message: conflict })
    const dir = join(classifiers, name)
    if (!(await exists(dir))) {
      errors.push({ file: dir, path: '$', message: `Classifier 'repo/${name}' has no folder` })
    } else if (!error) {
      const def = await loadClassifierDef(classifiers, name).catch(() => undefined)
      if (def) defs.set(name, def)
    }
  }
  for (const rule of policies.flatMap((policy) => policy.rules)) {
    const exprs = [rule.if, ...rule.override.map((override) => override.if)]
    for (const { lhs, op, rhs } of exprs.flatMap(comparisons)) {
      if (lhs.kind !== 'classifier') continue
      const { name, output } = lhs.call
      const def = defs.get(name.slice('repo/'.length))
      const reason = name.startsWith('repo/') && def && comparisonProblem(def, output, op, rhs)
      if (reason) {
        const message = `${name}${output ? `.${output}` : ''} ${op}: ${reason}`
        errors.push({ file: rule.sourceFile, path: rule.purpose, message })
      }
    }
  }
  if (errors.length > 0) throw new PolicyLoadError(errors)
}
