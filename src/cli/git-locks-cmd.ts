import { parseArgs } from 'node:util'
import { loadConfig } from '../config/load.js'
import { FLAG } from '../state/context.js'
import { dumps } from '../state/json.js'
import { checkGitLocks, EMPTY_STALE_SECONDS, STALE_SECONDS } from './git-locks.js'
import { defaultGitProcessCheck } from './git-process.js'
import type { CliIo } from './run.js'

const GIT_LOCKS_HELP = `Usage: supervisor git-locks [--remove-safe] [--json]

Lists the top-level .git/*.lock files of every configured checkout (each scope's
<checkoutRoot>/<name>, limited to the scope's repos and excludedRepos). A lock is removable when
no git process has its working directory in the checkout (a process in a worktree nested in it, such as .claude/worktrees/x, does not count), none of the current user's processes holds the lock file open
(git does until it commits), AND the lock is old enough: a 0-byte lock at least
${EMPTY_STALE_SECONDS} seconds old, or a non-empty lock at least ${STALE_SECONDS / 60} minutes old.
When processes cannot be inspected, the lock is treated as in use.

Without --remove-safe nothing is deleted. With it, only removable locks are, and each is reported
with removed true, except in a checkout that a scope in report mode selects: nothing there is ever
deleted (a removable lock shows removable true, removed false). A lock that is not removable is left alone for the caller to escalate.

Run it as a whole command line so it sees the host filesystem: inside the Claude Code sandbox,
.git/config.lock is a mount point that looks like a lock, but it is not a file on the host and is
never reported here.

Output is one line per lock, or with --json one object, {"locks": [{"repo", "path", "size",
"mtime", "mode", "ageSeconds", "gitProcess", "removable", "removed"}]}. Exit 0 on success, 1 on an error, 2 on a bad option.

Options:
  --remove-safe            Delete the removable locks
  --json                   Print JSON instead of lines
  -h, --help               Show help
`

export async function runGitLocksCommand(args: string[], io: CliIo): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    io.stdout(GIT_LOCKS_HELP)
    return 0
  }
  let values: { json?: boolean; 'remove-safe'?: boolean }
  try {
    values = parseArgs({ args, options: { json: FLAG, 'remove-safe': FLAG } }).values
  } catch (error) {
    io.stderr(`supervisor git-locks: ${(error as Error).message}\n${GIT_LOCKS_HELP}`)
    return 2
  }
  try {
    const { config } = await loadConfig(io.env, process.cwd())
    const check = io.gitProcessRunning ?? defaultGitProcessCheck(io.runProcess, io.procRoot)
    const remove = values['remove-safe'] === true
    const locks = await checkGitLocks(config.scopes, io.now(), check, remove)
    if (values.json === true) {
      io.stdout(`${dumps({ locks: locks.map((lock) => ({ ...lock })) })}\n`)
    } else {
      for (const lock of locks) {
        const state = lock.removed ? 'removed' : lock.removable ? 'removable' : 'kept'
        const active = lock.gitProcess ? ', git process active' : ''
        io.stdout(
          `${state} ${lock.path}: ${lock.size} bytes, ${lock.ageSeconds}s old (${lock.mtime})${active}\n`,
        )
      }
    }
    return 0
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`)
    return 1
  }
}
