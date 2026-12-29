import { readFile } from 'node:fs/promises'
import { alwaysHumanExclusionsFromConfig } from '../config/policy.js'
import {
  CHECKS,
  formatAnswered,
  formatHit,
  scanDiffDetailed,
  type CheckName,
  type Hit,
} from '../diffcheck/index.js'
import { PULL_NUMBER, REPOSITORY } from '../policy/facts-gh.js'
import { readDiff } from '../policy/classify-gh.js'
import type { CliIo } from './run.js'

export const DIFF_CHECK_HELP = `Usage:
  supervisor diff-check <owner>/<repo> <pr> [--check always-human|tradeoff] [--json]
  supervisor diff-check --diff <file> [--check always-human|tradeoff] [--json]

Scans a pull request's diff (read with \`gh api\`, read-only) or a unified diff file and prints each
hit with its file and line. Without --check both checks run.

always-human  Paths that always go to a person: CI workflows (except an edit that only moves
              existing actions to other SHA-pinned refs), release, signing and key material,
              secrets files, migrations, payments, privacy, and policy and classifier files.
              Content rules on added lines: workflow permissions and pull_request_target,
              secrets, private keys and tokens; on added or removed lines: locks and isolation
              levels; irreversible deletes (DROP, TRUNCATE, DELETE FROM, rm -rf, force pushes).
              Docs are skipped by the path and content rules.
tradeoff      A flake fix that trades coverage for green, in test, test-runner, CI and
              package.json files: an added retry, an added skip, a serialised suite, or a
              raised or added timeout (a changed line whose numbers only went up,
              a raised last argument of a test call such as "}, 2000)", or a new timeout).

Each hit has an answer, shown after it and as "answer" in --json. "escalate" is proved bad: the
policy check makes it a blocker and no classifier can overrule it. "uncertain" matched but is not
proved: a new timeout with a readable value and no earlier one to compare, or in a test file a
"timeout" option inside an object argument of an ordinary call (on its line or the lines above it),
whatever its value, with no earlier one to compare (a changed value still escalates, and runner,
hook and config calls get no such exception); the policy check asks one classifier about that hit,
and only a "no" clears it. A removed test can also be uncertain. Only "covered: yes" clears it.
A patch over 100,000 characters or a deleted test file without a replacement blocks that reading.
A diff GitHub will not return whole fails here.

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
        : await readDiff(io.runProcess, args.target.repository, args.target.number)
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
