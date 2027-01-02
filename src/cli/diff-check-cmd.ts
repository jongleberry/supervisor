import { readFile } from 'node:fs/promises'
import { alwaysHumanExclusionsFromConfig, checkoutFromConfig } from '../config/policy.js'
import {
  CHECKS,
  formatAnswered,
  formatHit,
  scanDiffDetailed,
  type CheckName,
  type Hit,
} from '../diffcheck/index.js'
import { PULL_NUMBER, REPOSITORY } from '../policy/facts-gh.js'
import { readChangedDiff } from '../pulldiff/index.js'
import type { CliIo } from './run.js'

export const DIFF_CHECK_HELP = `Usage:
  supervisor diff-check <owner>/<repo> <pr> [--check always-human|tradeoff] [--json]
  supervisor diff-check --diff <file> [--check always-human|tradeoff] [--json]

Scans a pull request's diff or a unified diff file and prints each hit with its file and line.
Without --check both checks run. The pull request's diff comes from local Git: its commits are
fetched into the configured checkout of the repository, or else into supervisor's own clone under
~/.cache/supervisor/clones. Nothing is checked out.

always-human  Paths that always go to a person: CI workflows (except an edit that only moves
              existing actions to other SHA-pinned refs), release, signing and key material,
              secrets files, migrations, payments, privacy, and policy and classifier files.
              Content rules on added lines: workflow permissions and pull_request_target,
              secrets, private keys and tokens; on added or removed lines: locks and isolation
              levels; irreversible deletes (DROP, TRUNCATE, DELETE FROM, rm -rf, force pushes).
              Docs are skipped by the path and content rules.
tradeoff      A test change that can trade coverage for green. No rule reads the code. A change to
              tests, test-runner configuration or package.json scripts raises one question for each
              concern: retries, skips, exclusions, serial runs, longer timeouts and removed tests.

Each hit has an answer, shown after it and as "answer" in --json. "escalate" goes to a person: the
policy check makes it a blocker and no classifier can overrule it. "uncertain" is a question that the
policy check asks a small classifier about the change, and only a "no" clears it. A test change over
100,000 characters, or one that hiding a private key would hide in part, escalates instead.
A diff that cannot be read whole fails here.

Exit codes: 0 no hits, 1 at least one hit, 2 the diff could not be read.
`

interface Args {
  target: { repository: string; number: number } | { file: string }
  checks: readonly CheckName[]
  json: boolean
}

function parseArgs(argv: string[]): Args | string {
  const positionals: string[] = []
  let file: string | undefined
  let checks: readonly CheckName[] = CHECKS
  let json = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!
    if (arg === '--json') json = true
    else if (arg === '--diff' && i + 1 < argv.length) file = argv[++i]!
    else if (arg === '--check' && i + 1 < argv.length) {
      const name = argv[++i]!
      const found = CHECKS.find((check) => check === name)
      if (!found) return `--check must be one of: ${CHECKS.join(', ')}.`
      checks = [found]
    } else if (!arg.startsWith('-')) positionals.push(arg)
    else return `Unknown or incomplete option: ${arg}`
  }
  if (file !== undefined) {
    if (positionals.length > 0) return '--diff cannot be combined with <owner>/<repo> <pr>.'
    return { target: { file }, checks, json }
  }
  const [repository, number, ...extra] = positionals
  if (repository === undefined || number === undefined || extra.length > 0) {
    return 'Expected <owner>/<repo> <pr>, or --diff <file>.'
  }
  if (!REPOSITORY.test(repository)) return `'${repository}' must look like <owner>/<repo>.`
  if (!PULL_NUMBER.test(number)) return `'${number}' must be a pull request number.`
  return { target: { repository, number: Number(number) }, checks, json }
}

async function readTargetDiff(
  { repository, number }: { repository: string; number: number },
  io: CliIo,
): Promise<string> {
  // The config only says where to read: without it, supervisor's own clone gives the same diff.
  const repoDir = await checkoutFromConfig(io.env, process.cwd(), repository).catch(() => undefined)
  return await readChangedDiff(io.runProcess, { repository, pr: number, repoDir, env: io.env })
}

export async function runDiffCheck(argv: string[], io: CliIo): Promise<number> {
  const args = parseArgs(argv)
  if (typeof args === 'string') {
    io.stderr(`${args}\n${DIFF_CHECK_HELP}`)
    return 2
  }
  let diff: string
  try {
    diff =
      'file' in args.target
        ? await readFile(args.target.file, 'utf8')
        : await readTargetDiff(args.target, io)
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
  if ('file' in args.target && diff.trim() === '') {
    io.stderr(`${args.target.file} is empty, so no diff was checked.\n`)
    return 2
  }
  let hits: Hit[]
  let excluded: Hit[]
  try {
    const scope =
      'repository' in args.target && args.checks.includes('always-human')
        ? {
            repository: args.target.repository,
            exclusions: await alwaysHumanExclusionsFromConfig(io.env, process.cwd()),
          }
        : undefined
    ;({ hits, excluded } = scanDiffDetailed(diff, args.checks, scope))
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
  if (args.json) {
    const out = excluded.length > 0 ? { hits, excluded } : { hits }
    io.stdout(`${JSON.stringify(out, null, 2)}\n`)
  } else {
    const lines = [
      ...(hits.length === 0 ? ['No hits.'] : hits.map(formatAnswered)),
      ...excluded.map(
        (hit) => `excluded by mergeAuthority.alwaysHumanExclusions: ${formatHit(hit)}`,
      ),
    ]
    io.stdout(`${lines.join('\n')}\n`)
  }
  return hits.length === 0 ? 0 : 1
}
