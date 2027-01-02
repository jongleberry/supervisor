import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess, type RunProcess } from '../../src/state/process.js'
import { gitCommand } from './git-diff.js'

export const REPO = 'example-org/app'
export const AUTHOR = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test']

export async function git(dir: string, ...args: string[]): Promise<string> {
  const done = await runProcess('git', ['-C', dir, ...args])
  if (done.code !== 0) throw new Error(done.stderr)
  return done.stdout.trim()
}

/** A scratch checkout and the local repository that stands in for GitHub. */
export async function scratchRepo() {
  const temp = await mkdtemp(join(tmpdir(), 'supervisor-pulldiff-'))
  const origin = join(temp, 'origin.git')
  const work = join(temp, 'work')
  const env = { XDG_CACHE_HOME: join(temp, 'cache') }
  const calls: Array<{ command: string; args: string[] }> = []

  async function commit(files: Record<string, string>): Promise<string> {
    for (const [path, text] of Object.entries(files)) await writeFile(join(work, path), text)
    await git(work, 'add', '-A')
    await git(work, ...AUTHOR, 'commit', '--quiet', '--no-gpg-sign', '-m', 'change')
    return await git(work, 'rev-parse', 'HEAD')
  }

  /** Real Git, with the GitHub remote served from `origin` and `gh pr view` answered. */
  const github =
    (head: string, originUrl = `https://github.com/${REPO}.git`): RunProcess =>
    async (command, args, options) => {
      calls.push({ command, args })
      if (command === 'gh') {
        const baseRefOid = await git(origin, 'rev-parse', 'main')
        const pull = { baseRefOid, baseRefName: 'main', headRefOid: head }
        return { code: 0, stdout: JSON.stringify(pull), stderr: '' }
      }
      const local = args.map((arg) => arg.replace(`https://github.com/${REPO}.git`, origin))
      const done = await runProcess(command, local, options)
      const asksUrl = gitCommand(args)[0] === 'remote' && done.code === 0
      return asksUrl ? { ...done, stdout: `${originUrl}\n` } : done
    }

  /** Pushes a branch with these files on top of main, as a pull request would. */
  async function pullRequest(files: Record<string, string>): Promise<string> {
    await git(work, 'switch', '--quiet', '-c', 'topic')
    const head = await commit(files)
    await git(work, 'push', '--quiet', 'origin', 'topic')
    await git(work, 'switch', '--quiet', 'main')
    return head
  }

  await mkdir(work)
  await git(temp, 'init', '--quiet', '--bare', '-b', 'main', origin)
  await git(work, 'init', '--quiet', '-b', 'main')
  await git(work, 'remote', 'add', 'origin', origin)
  await commit({ 'a.ts': 'one\n' })
  await git(work, 'push', '--quiet', 'origin', 'main')
  const remove = () => rm(temp, { recursive: true, force: true })
  return { temp, origin, work, env, calls, commit, github, pullRequest, remove }
}
