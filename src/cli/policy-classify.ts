import { resolve } from 'node:path'
import { PULL_NUMBER, REPOSITORY } from '../lib/gh-api.js'
import { answerClassifier } from '../policy/classify-answer.js'
import { collectClassifiers, type MissingResult } from '../policy/classify-collect.js'
import { prepareClassifiers } from '../policy/classify-prepare.js'
import { resolveRequestedPolicy } from '../policy/resolve.js'
import { fieldNames, jsonText, OptionError, unknownOption } from './policy-fields.js'
import type { CliIo } from './run.js'

interface ClassifyArgs {
  positionals: string[]
  supervisorPolicy: boolean
  out: string
  values: Map<string, string>
}

/** The manifest keys known before anything is read, and the keys of `pull`. */
const MANIFEST_KEYS = new Set(['pull', 'classifiers', 'codeReview'])
const PULL_KEYS = new Set(['repository', 'number', 'head'])

/**
 * Checks only what a `--fields` list can be checked against before prepare writes anything: the
 * top-level key and, under `pull`, its subkey (no deeper, as each is a scalar). Deeper names under `classifiers` depend on the
 * manifest that is built, so the printing step checks them.
 */
function checkEarlyFields(spec: string): void {
  for (const name of fieldNames(spec)) {
    const [top, sub, ...below] = name.split('.')
    // Every `pull` field is a string or a number, so nothing can be selected below one.
    const badPull = top === 'pull' && sub !== undefined && (!PULL_KEYS.has(sub) || below.length > 0)
    if (!MANIFEST_KEYS.has(top!) || badPull) throw new OptionError(`Unknown field: ${name}`)
  }
}

const VALUE_OPTIONS = new Set([
  '--dir',
  '--repo-dir',
  '--out',
  '--reviewer',
  '--name',
  '--reply-file',
  '--fields',
])

/** The parsed arguments, or the usage error to print. */
function parseArgs(args: string[]): ClassifyArgs | string | OptionError {
  const values = new Map<string, string>()
  const positionals: string[] = []
  let supervisorPolicy = false
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!
    if (VALUE_OPTIONS.has(arg) && i + 1 < args.length) values.set(arg, args[++i]!)
    else if (arg === '--supervisor-policy') supervisorPolicy = true
    else if (!arg.startsWith('-')) positionals.push(arg)
    else if (VALUE_OPTIONS.has(arg)) return `Unknown or incomplete option: ${arg}`
    else return unknownOption(arg)
  }
  const out = values.get('--out')
  if (!out) return '--out is required.'
  return { positionals, supervisorPolicy, out: resolve(out), values }
}

/** Whether anything but `--out` and the `allowed` options was given. */
function hasOther(args: ClassifyArgs, allowed: string[]): boolean {
  const extra = [...args.values.keys()].some((key) => key !== '--out' && !allowed.includes(key))
  return args.positionals.length > 0 || extra || args.supervisorPolicy
}

const depsOf = (io: CliIo) => ({ env: io.env, cwd: process.cwd(), runProcess: io.runProcess })

async function prepare(args: ClassifyArgs, io: CliIo): Promise<number | string> {
  if (args.values.has('--reviewer')) return '--reviewer is only valid with classify-collect.'
  if (args.values.has('--name') || args.values.has('--reply-file')) {
    return '--name and --reply-file are only valid with classify-answer.'
  }
  // A bad field list is refused before anything is read or written.
  const fields = args.values.get('--fields')
  if (fields !== undefined) checkEarlyFields(fields)
  const [repository, number, ...extra] = args.positionals
  if (repository === undefined || number === undefined || extra.length > 0) {
    return 'Expected <owner>/<repo> <pr>.'
  }
  if (!REPOSITORY.test(repository)) return `'${repository}' must look like <owner>/<repo>.`
  if (!PULL_NUMBER.test(number)) return `'${number}' must be a pull request number.`
  // The directory is the one policy check resolves: the flags, else the supervisor config.
  const source = await resolveRequestedPolicy(io.env, process.cwd(), repository, {
    dir: args.values.get('--dir'),
    repoDir: args.values.get('--repo-dir'),
    supervisorPolicy: args.supervisorPolicy,
  })
  const request = { ...source, repository, pr: Number(number), out: args.out }
  const manifest = await prepareClassifiers(request, depsOf(io))
  // The manifest file is always whole; --fields only narrows what is printed.
  io.stdout(jsonText(manifest, fields))
  return 0
}

async function answer(args: ClassifyArgs, io: CliIo): Promise<number | string> {
  if (hasOther(args, ['--name', '--reply-file'])) {
    return 'classify-answer takes only --out, --name and --reply-file.'
  }
  const name = args.values.get('--name')
  const replyFile = args.values.get('--reply-file')
  if (name === undefined || replyFile === undefined) return '--name and --reply-file are required.'
  const outcome = await answerClassifier({ out: args.out, name, replyFile })
  if ('refused' in outcome) {
    io.stderr(`${outcome.key}: reply refused, nothing written: ${outcome.refused}\n`)
    return 1
  }
  io.stdout(`${outcome.answer}\n`)
  return 0
}

async function collect(args: ClassifyArgs, io: CliIo): Promise<number | string> {
  if (hasOther(args, ['--reviewer'])) return 'classify-collect takes only --out and --reviewer.'
  const reviewer = args.values.get('--reviewer')
  const onMissing = ({ key, reason }: MissingResult) => io.stderr(`${key}: no result: ${reason}\n`)
  const outcome = await collectClassifiers({ out: args.out, reviewer, onMissing }, depsOf(io))
  if ('moved' in outcome) {
    io.stderr(`${outcome.moved}\n`)
    return 1
  }
  io.stdout(`${outcome.file}\n`)
  return 0
}

export async function runClassify(
  command: 'prepare' | 'collect' | 'answer',
  argv: string[],
  io: CliIo,
  help: string,
): Promise<number> {
  const args = parseArgs(argv)
  if (args instanceof OptionError) {
    io.stderr(`${args.message}\n`)
    return 2
  }
  try {
    const run = { prepare, collect, answer }[command]
    const result = typeof args === 'string' ? args : await run(args, io)
    if (typeof result === 'number') return result
    io.stderr(`${result}\n${help}`)
    return 2
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
}
