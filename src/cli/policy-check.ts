import { configuredStateDir, logCheck } from '../policylog/store.js'
import { timestamp } from '../state/store.js'
import { shadowRulesFromConfig } from '../config/policy.js'
import { evaluatePolicies } from '../policy/evaluate.js'
import { PULL_NUMBER, REPOSITORY } from '../policy/facts-gh.js'
import type { PullFacts } from '../policy/facts.js'
import { checkPull, type PullCheckResult } from '../policy/pull-check.js'
import {
  collectPullCheckFacts,
  loadPolicySet,
  parseClassifiersData,
  runPullCheck,
  type ClassifiersInput,
  type PullCheckDeps,
  type PullCheckRequest,
} from '../policy/run-check.js'
import type { EvaluationInput } from '../policy/types.js'
import { readInput, readJson } from './policy-check-input.js'
import { jsonText, OptionError, unknownOption } from './policy-fields.js'
import { resolveCliPolicy } from './policy-resolve.js'
import { formatHumanCheck, formatPullCheck } from './policy-format.js'
import type { CliIo } from './run.js'

interface CheckArgs {
  positionals: string[]
  dir?: string
  input?: string
  classifiers?: string
  classifiersUnavailable: string[]
  repoDir?: string
  fields?: string
  json: boolean
  supervisorPolicy: boolean
  printInput: boolean
}

const VALUE_OPTIONS: Record<string, 'dir' | 'input' | 'classifiers' | 'repoDir' | 'fields'> = {
  '--fields': 'fields',
  '--dir': 'dir',
  '--input': 'input',
  '--classifiers': 'classifiers',
  '--repo-dir': 'repoDir',
}
const FLAGS: Record<string, 'json' | 'supervisorPolicy' | 'printInput'> = {
  '--json': 'json',
  '--supervisor-policy': 'supervisorPolicy',
  '--print-input': 'printInput',
}

/** The parsed arguments, or the usage error to print. */
function parseArgs(args: string[]): CheckArgs | string | OptionError {
  const parsed: CheckArgs = {
    positionals: [],
    classifiersUnavailable: [],
    json: false,
    supervisorPolicy: false,
    printInput: false,
  }
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!
    const value = Object.hasOwn(VALUE_OPTIONS, arg) ? VALUE_OPTIONS[arg] : undefined
    const flag = Object.hasOwn(FLAGS, arg) ? FLAGS[arg] : undefined
    if (arg === '--classifiers-unavailable' && i + 1 < args.length) {
      const names = args[++i]!.split(',').map((name) => name.trim())
      parsed.classifiersUnavailable.push(...names.filter(Boolean))
    } else if (value && i + 1 < args.length) parsed[value] = args[++i]!
    else if (flag) parsed[flag] = true
    else if (!arg.startsWith('-')) parsed.positionals.push(arg)
    else if (value) return `Unknown or incomplete option: ${arg}`
    else return unknownOption(arg)
  }
  const [repository, number, ...extra] = parsed.positionals
  if (repository === undefined) {
    if (!parsed.input) return 'Expected <owner>/<repo> <pr>, or --input <json>.'
    if (parsed.classifiers || parsed.printInput || parsed.classifiersUnavailable.length > 0) {
      return '--classifiers, --classifiers-unavailable and --print-input need <owner>/<repo> <pr>.'
    }
    return parsed
  }
  if (number === undefined || extra.length > 0) return 'Expected <owner>/<repo> <pr>.'
  if (!REPOSITORY.test(repository)) return `'${repository}' must look like <owner>/<repo>.`
  if (!PULL_NUMBER.test(number)) return `'${number}' must be a pull request number.`
  if (parsed.input) return '--input cannot be combined with <owner>/<repo> <pr>.'
  return parsed
}

export async function readClassifiers(path: string): Promise<ClassifiersInput> {
  return parseClassifiersData(await readJson(path, 'classifiers'))
}

function inputRepository(input: EvaluationInput | PullFacts): string | undefined {
  const candidate = input.facts?.repository
  return typeof candidate === 'string' && REPOSITORY.test(candidate) ? candidate : undefined
}

type PolicyFlags = Pick<CheckArgs, 'dir' | 'repoDir' | 'supervisorPolicy'> & {
  classifiersUnavailable?: readonly string[]
}

async function pullCheckRequest(
  repository: string,
  number: string,
  classifiers: ClassifiersInput | undefined,
  flags: PolicyFlags,
  deps: PullCheckDeps,
  reviewer?: string,
): Promise<PullCheckRequest> {
  const source = await resolveCliPolicy(deps.env, deps.cwd, repository, flags)
  return {
    repository,
    pr: Number(number),
    ...source,
    ...(classifiers ? { classifiers } : {}),
    ...(flags.classifiersUnavailable?.length
      ? { classifiersUnavailable: flags.classifiersUnavailable }
      : {}),
    ...(reviewer ? { reviewer } : {}),
  }
}

/**
 * The check of one pull request, as `supervisor policy check <owner>/<repo> <N> --json` prints it.
 * With no `dir` or `repoDir` in `flags` the policy comes from the supervisor config alone.
 */
export async function pullCheckResult(
  repository: string,
  number: string,
  classifiers: ClassifiersInput | undefined,
  flags: PolicyFlags,
  deps: PullCheckDeps,
  reviewer?: string,
): Promise<PullCheckResult> {
  const request = await pullCheckRequest(repository, number, classifiers, flags, deps, reviewer)
  return await runPullCheck(request, deps)
}

/** --fields selects from the JSON object, so it prints JSON as --json does. */
const wantsJson = (args: CheckArgs): boolean => args.json || args.fields !== undefined

async function checkPullRequest(args: CheckArgs, io: CliIo): Promise<number> {
  const [repository, number] = args.positionals as [string, string]
  const deps: PullCheckDeps = {
    env: io.env,
    cwd: process.cwd(),
    runProcess: io.runProcess,
    shepherdStatus: io.shepherdStatus,
  }
  const classifiers = args.classifiers ? await readClassifiers(args.classifiers) : undefined
  if (args.printInput) {
    const request = await pullCheckRequest(repository, number, classifiers, args, deps)
    const { facts } = await collectPullCheckFacts(request, deps)
    io.stdout(jsonText(facts, args.fields))
    return 0
  }
  const result = await pullCheckResult(repository, number, classifiers, args, deps)
  const stateDir = await configuredStateDir(io.env, deps.cwd)
  if (stateDir !== undefined) {
    await logCheck(stateDir, result, 'policy-check', timestamp(io.now()), io.stderr)
  }
  io.stdout(wantsJson(args) ? jsonText(result, args.fields) : formatPullCheck(result))
  return result.nextStep.action === 'merge' ? 0 : 1
}

export async function runCheck(argv: string[], io: CliIo, help: string): Promise<number> {
  const args = parseArgs(argv)
  if (args instanceof OptionError) {
    io.stderr(`${args.message}\n`)
    return 2
  }
  if (typeof args === 'string') {
    io.stderr(`${args}\n${help}`)
    return 2
  }
  try {
    if (args.positionals.length > 0) return await checkPullRequest(args, io)
    const input = await readInput(args.input!)
    const cwd = process.cwd()
    const source = await resolveCliPolicy(io.env, cwd, inputRepository(input), args)
    const policies = await loadPolicySet(source, io.env, cwd)
    const collected = 'blockers' in input
    const result = collected
      ? checkPull(policies, input, await shadowRulesFromConfig(io.env, cwd))
      : evaluatePolicies(policies, input)
    const text = collected ? formatPullCheck(result as PullCheckResult) : formatHumanCheck(result)
    io.stdout(wantsJson(args) ? jsonText(result, args.fields) : text)
    return result.nextStep.action === 'merge' ? 0 : 1
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
}
