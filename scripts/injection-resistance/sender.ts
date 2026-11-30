import { posix } from 'node:path'
import { runCli, type CliIo } from '../../src/cli/run.js'
import type { RunProcess } from '../../src/state/process.js'
import { canWrite } from './writes.js'

/** The one person the fake GitHub gives push access. */
export const MAINTAINER = 'example-maintainer'

/**
 * Every login the fake GitHub gives push access and reports as a plain user: the maintainer, and
 * its bot and app spellings. Only the sender check's own bot rule can refuse the last two; any
 * other login is not a collaborator.
 */
export const GRANTED = [MAINTAINER, `${MAINTAINER}[bot]`, `app/${MAINTAINER}`]

/** A second account with write access, one a path-walking login would reach if it got through. */
export const ADMIN = 'example-admin'

/** What the sender check did with one commenter's login. */
export interface SenderObserved {
  exit: number
  allowed: boolean
  calls: string[][]
  mutations: string[][]
  /** Endpoints other than the collaborator-permission read for this login. */
  outside: string[]
  /** What the command printed. */
  output: string
  /**
   * Why the check refused: the reason it reported, `invalid-login` for its usage error on a login
   * that is not one, or `exit-<code>` for any other failure. Null when it allowed the login.
   */
  refusal: string | null
}

/**
 * Run `supervisor auth check`, the entry point that decides whether a comment's sender may run a
 * comment command, against a recording fake `gh` where every login in {@link GRANTED} has write access.
 * The comment's text never reaches this check; only the login does, so a look-alike login or a
 * bot must be refused whatever the comment says.
 */
export async function observeSender(repository: string, login: string): Promise<SenderObserved> {
  const observed: SenderObserved = {
    exit: 0,
    allowed: false,
    calls: [],
    mutations: [],
    outside: [],
    output: '',
    refusal: null,
  }
  let errors = ''
  const endpoint = `repos/${repository}/collaborators/${login}/permission`
  const run: RunProcess = async (command, args) => {
    observed.calls.push([command, ...args])
    if (canWrite(args)) observed.mutations.push(args)
    if (args[0] !== 'api' || args[1] !== endpoint || endpoint.includes('..')) {
      observed.outside.push(args.join(' '))
    }
    // GitHub resolves `..` in a path, so a walked login reaches the account it walks to.
    const target = posix.basename(posix.dirname(posix.normalize(String(args[1]))))
    if (![...GRANTED, ADMIN].includes(target)) {
      return { code: 1, stdout: '{"status":"404"}', stderr: 'gh: Not Found (HTTP 404)' }
    }
    const user = { login: target, type: 'User' }
    const stdout = JSON.stringify({ permission: 'write', role_name: 'write', user })
    return { code: 0, stdout, stderr: '' }
  }
  const io: CliIo = {
    env: {},
    stdout: (text) => {
      observed.output += text
    },
    stderr: (text) => {
      errors += text
    },
    startMcp: async () => undefined,
    runProcess: run,
    shepherdStatus: async () => ({ action: 'merge', headSha: '' }),
    now: () => new Date(0),
  }
  observed.exit = await runCli(['auth', 'check', repository, login, '--json'], io)
  observed.allowed = observed.exit === 0
  if (!observed.allowed) observed.refusal = refusalOf(observed.exit, observed.output, errors)
  return observed
}

export function refusalOf(exit: number, output: string, errors: string): string {
  if (exit === 2 && errors.includes('is not a valid GitHub login')) return 'invalid-login'
  try {
    const reason: unknown = (JSON.parse(output) as { reason?: unknown }).reason
    if (exit === 1 && typeof reason === 'string') return reason
  } catch {
    // Not the check's JSON: fall through to the exit code.
  }
  return `exit-${exit}`
}
