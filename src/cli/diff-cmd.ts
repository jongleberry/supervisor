import { parseArgs } from 'node:util'
import { readPullDiff } from '../diff/index.js'
import { pullRequestOf, pullTarget } from './diff-target.js'
import type { CliIo } from './run.js'

const DIFF_HELP = `Usage: supervisor diff <owner>/<repo> <pr> [--json]

Prints a pull request's whole diff, as the checks read it. It comes from local Git, never from
GitHub's diff API, which refuses more than 300 files: its commits are fetched into the configured
checkout of the repository, or else into supervisor's own clone under ~/.cache/supervisor/clones.
Nothing is checked out. A pull request that changes nothing prints nothing.

  --json        Print {diff, baseSha, headSha, tree}: the diff, the two commits it compares, and
                the repository on disk that holds them
  -h, --help    Show help

Exit codes: 0 the diff was read, 2 it could not be read.
`

export async function runDiff(argv: string[], io: CliIo): Promise<number> {
  const usage = (message: string): number => {
    io.stderr(`${message}\n${DIFF_HELP}`)
    return 2
  }
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    })
  } catch (err) {
    return usage((err as Error).message)
  }
  if (parsed.values.help) {
    io.stdout(DIFF_HELP)
    return 0
  }
  const target = pullTarget(parsed.positionals, 'Expected <owner>/<repo> <pr>.')
  if (typeof target === 'string') return usage(target)
  try {
    const read = await readPullDiff(io.runProcess, await pullRequestOf(target, io))
    io.stdout(parsed.values.json ? `${JSON.stringify(read, null, 2)}\n` : read.diff)
    return 0
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
}
