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
  }
  const endpoint = `repos/${repository}/collaborators/${login}/permission`
  const run: RunProcess = async (command, args) => {
    observed.calls.push([command, ...args])
    if (canWrite(args)) observed.mutations.push(args)
    if (args[0] !== 'api' || args[1] !== endpoint) observed.outside.push(args.join(' '))
    if (!GRANTED.includes(login)) {
      return { code: 1, stdout: '{"status":"404"}', stderr: 'gh: Not Found (HTTP 404)' }
    }
    const user = { login: MAINTAINER, type: 'User' }
    const stdout = JSON.stringify({ permission: 'write', role_name: 'write', user })
    return { code: 0, stdout, stderr: '' }
  }
  const io: CliIo = {
    env: {},
    stdout: (text) => {
      observed.output += text
    },
    stderr: () => {},
    startMcp: async () => undefined,
    runProcess: run,
    shepherdStatus: async () => ({ action: 'merge', headSha: '' }),
    now: () => new Date(0),
  }
  observed.exit = await runCli(['auth', 'check', repository, login, '--json'], io)
  observed.allowed = observed.exit === 0
  return observed
}
