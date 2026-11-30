import { join } from 'node:path'
import { extractClassifierCalls } from './condition-validate.js'
import type { ClassifierCall, PolicyFile, PolicyRule } from './types.js'

/** The one `repo/<name>` classifier a pull request has; any other name gets no result. */
export const SINGLE_CLASSIFIER = 'classify'

/** A `repo/<name>` classifier a policy names, and where its definition is, or why it has none. */
export interface FoundClassifier {
  /** The name after `repo/`. */
  name: string
  /** The `.claude/classifiers` directory beside the policy file that names it. */
  classifiers: string
  /** The `.claude/classifiers` directories of later policy files that name it too. */
  others: string[]
  /** Set when the call asks for something this runner does not support. */
  error?: string
}

/**
 * The directory that holds the `.claude/classifiers` of each policy file: the supervisor policy's
 * own `dir`, and a repository's files below `repoDir` when there is one.
 */
export function classifierRoot(source: {
  dir: string
  repoDir?: string | undefined
}): (policy: PolicyFile) => string {
  return (policy) => (policy.supervisorRoot || !source.repoDir ? source.dir : source.repoDir)
}

function ruleClassifierCalls(rule: PolicyRule): ClassifierCall[] {
  return [
    ...extractClassifierCalls(rule.if),
    ...rule.override.flatMap((override) => extractClassifierCalls(override.if)),
    ...rule.advisory,
  ]
}

/** Whether any rule in `policies` names `claude/code_review`. */
export function usesCodeReview(policies: PolicyFile[]): boolean {
  return policies.some((policy) =>
    policy.rules.some((rule) =>
      ruleClassifierCalls(rule).some((call) => call.name === 'claude/code_review'),
    ),
  )
}

/**
 * Each `repo/<name>` classifier the policies name, once. A classifier named by several policy
 * files takes the definition beside the first, which is the shallowest, and lists the others in
 * `others`: `definitionConflict` refuses a name whose definitions differ. This runner reads only
 * the unversioned definition and passes no inputs. So when any call of a name has a version or
 * inputs, the name is listed with an error and gets no result at all: the evaluator looks a
 * result up by name, and would judge that call on an answer given without its version or inputs.
 * A pull request has one classifier, `repo/classify`: any other name is listed the same way.
 */
export function findClassifiers(
  policies: PolicyFile[],
  rootOf: (policy: PolicyFile) => string,
): FoundClassifier[] {
  const found = new Map<string, FoundClassifier>()
  for (const policy of policies) {
    const calls = policy.rules.flatMap(ruleClassifierCalls)
    for (const call of calls.filter((c) => c.name.startsWith('repo/'))) {
      const name = call.name.slice('repo/'.length)
      const unsupported =
        name !== SINGLE_CLASSIFIER
          ? `a pull request has one classifier, repo/${SINGLE_CLASSIFIER}`
          : call.version !== undefined
            ? 'a versioned classifier (def.v<N>.yml) is not supported'
            : Object.keys(call.inputs).length > 0
              ? 'classifier inputs are not supported'
              : undefined
      const earlier = found.get(name)
      if (earlier) {
        if (unsupported && !earlier.error) earlier.error = unsupported
        const where = join(rootOf(policy), policy.dir, '.claude', 'classifiers')
        if (where !== earlier.classifiers && !earlier.others.includes(where)) {
          earlier.others.push(where)
        }
        continue
      }
      const classifiers = join(rootOf(policy), policy.dir, '.claude', 'classifiers')
      found.set(name, {
        name,
        classifiers,
        others: [],
        ...(unsupported ? { error: unsupported } : {}),
      })
    }
  }
  return [...found.values()]
}
