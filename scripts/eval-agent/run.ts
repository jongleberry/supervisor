import { join } from 'node:path'

/** Everything with a side effect, so a test can stand in for the file system and for `claude`. */
export type Deps = {
  repoRoot: string
  makeTempDir: () => Promise<string>
  /** Writes the committed tree of `repoRoot` (HEAD) into `dest`. */
  exportHead: (repoRoot: string, dest: string) => Promise<void>
  /** Runs `claude` with `args` in `cwd`, inheriting stdio, and resolves to its exit code. */
  runClaude: (args: string[], cwd: string) => Promise<number>
  /** Copies a directory tree if it exists; a missing `from` is not an error. */
  copyDir: (from: string, to: string) => Promise<void>
  removeDir: (dir: string) => Promise<void>
}

/** The arguments for `claude`: `plugin eval`, then everything the caller passed, unchanged. */
export function claudeArgs(given: readonly string[]): string[] {
  // pnpm forwards a `--` written after the script name, so `pnpm run evals -- --runs 1` arrives with it.
  return ['plugin', 'eval', ...(given[0] === '--' ? given.slice(1) : given)]
}

export function resultsDir(root: string): string {
  return join(root, 'evals', 'results')
}

/**
 * Runs `claude plugin eval` from a fresh export of HEAD and brings the results back.
 *
 * `claude plugin eval` hands the agent one `--disallowed-tools=` argument holding a deny rule for
 * every file and folder in the plugin directory that is not plugin content. A checkout with
 * `node_modules` or `.claude/worktrees` pushes it past Linux's 128 KiB per-argument limit and
 * every attempt fails with `E2BIG`. A clean export has neither.
 */
export async function run(given: readonly string[], deps: Deps): Promise<number> {
  const dir = await deps.makeTempDir()
  let keep = false
  try {
    await deps.exportHead(deps.repoRoot, dir)
    const code = await deps.runClaude(claudeArgs(given), dir)
    try {
      await deps.copyDir(resultsDir(dir), resultsDir(deps.repoRoot))
    } catch (err) {
      // The export holds the only complete copy of the results: leave it for the user.
      keep = true
      throw new Error(`could not copy the results out of ${dir}; kept it`, { cause: err })
    }
    return code
  } finally {
    if (!keep) await deps.removeDir(dir)
  }
}
