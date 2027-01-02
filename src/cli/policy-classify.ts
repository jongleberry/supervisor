import type { ClassifierOutput } from '../diffcheck/types.js'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { alwaysHumanExclusionsFromConfig, checkoutFromConfig } from '../config/policy.js'
import { loadClassifierDef } from '../policy/classifier-def.js'
import {
  buildClassifierInput,
  INPUT_TOO_LARGE,
  MAX_INPUT_BYTES,
} from '../policy/classifier-input.js'
import { classifierRoot, findClassifiers, usesCodeReview } from '../policy/classify-find.js'
import { readHead } from '../policy/classify-gh.js'
import { loadPolicySet } from '../policy/run-check.js'
import { FactsError, PULL_NUMBER, REPOSITORY } from '../lib/gh-api.js'
import { readChangedDiff } from '../pulldiff/index.js'
import { hitEntries } from './policy-classify-hits.js'
import { answerClassifier } from './policy-classify-answer.js'
import { collectClassifiers } from './policy-classify-collect.js'
import { fieldNames, jsonText, OptionError, unknownOption } from './policy-fields.js'
import { resolveRequestedPolicy } from '../policy/resolve.js'
import type { CliIo } from './run.js'

/** What `classify-prepare` wrote for one classifier, or why it wrote nothing. */
export type ManifestEntry =
  | {
      name: string
      /** Where the result goes in the classifiers file; `repo/<name>` when not set. */
      key?: string
      input: string
      answer: string
      model: string
      outputs: Record<string, ClassifierOutput>
    }
  | { name: string; key?: string; error: string; oversized?: true }

export interface Manifest {
  pull: { repository: string; number: number; head: string }
  classifiers: ManifestEntry[]
  /** Set when at least one loaded policy names `claude/code_review`. */
  codeReview?: true
}

export interface ClassifyArgs {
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
  const policies = await loadPolicySet(source, io.env, process.cwd())
  const found = findClassifiers(policies, classifierRoot(source))
  const codeReview = usesCodeReview(policies)

  const pr = Number(number)
  const head = await readHead(io.runProcess, repository, pr)
  const repoDir = source.repoDir ?? (await checkoutFromConfig(io.env, process.cwd(), repository))
  const diff = await readChangedDiff(io.runProcess, {
    repository,
    pr,
    head,
    repoDir,
    env: io.env,
  })
  if ((await readHead(io.runProcess, repository, pr)) !== head) {
    throw new FactsError(`${repository}#${pr} got a new head while its diff was read`)
  }
  await mkdir(args.out, { recursive: true })
  const classifiers: ManifestEntry[] = []
  for (const { name, classifiers: where, error } of found) {
    let entry: ManifestEntry
    try {
      if (error) throw new Error(error)
      const def = await loadClassifierDef(where, name)
      const input = join(args.out, `${name}.md`)
      const answer = join(args.out, `${name}.answer.json`)
      const text = buildClassifierInput(name, def, diff)
      if (Buffer.byteLength(text) > MAX_INPUT_BYTES) {
        classifiers.push({ name, error: INPUT_TOO_LARGE, oversized: true })
        continue
      }
      await writeFile(input, text)
      await rm(answer, { force: true })
      entry = { name, input, answer, model: def.model, outputs: def.outputs }
    } catch (err) {
      entry = { name, error: (err as Error).message }
    }
    classifiers.push(entry)
  }
  classifiers.push(
    ...(await hitEntries(diff, args.out, {
      repository,
      exclusions: await alwaysHumanExclusionsFromConfig(io.env, process.cwd()),
    })),
  )
  const manifest: Manifest = {
    pull: { repository, number: pr, head },
    classifiers,
    ...(codeReview ? { codeReview: true } : {}),
  }
  // The manifest file is always whole; --fields only narrows what is printed.
  await writeFile(join(args.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  io.stdout(jsonText(manifest, args.values.get('--fields')))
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
    const run = { prepare, collect: collectClassifiers, answer: answerClassifier }[command]
    const result = typeof args === 'string' ? args : await run(args, io)
    if (typeof result === 'number') return result
    io.stderr(`${result}\n${help}`)
    return 2
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
}
