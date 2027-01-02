import { homedir } from 'node:os'
import { join } from 'node:path'
import { stripCredentials } from '../pr/redact.js'
import type { RunProcess } from '../state/process.js'

const GIT_TIMEOUT_MS = 600_000
/** Git knows this object without storing it. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

/**
 * Options that make a diff depend on its two commits alone. A checkout's attributes can turn a
 * changed file into "Binary files differ", its replace refs can swap a commit, and its diff
 * settings can drop files or prefixes, so a changed line could be missed.
 */
const FIXED_OPTIONS = [
  '--no-replace-objects',
  `--attr-source=${EMPTY_TREE}`,
  ...[
    'core.attributesFile=/dev/null',
    'core.bigFileThreshold=512m',
    'core.quotePath=true',
    'diff.algorithm=default',
    'diff.context=3',
    'diff.dstPrefix=b/',
    'diff.ignoreSubmodules=none',
    'diff.interHunkContext=0',
    'diff.mnemonicPrefix=false',
    'diff.noprefix=false',
    'diff.orderFile=/dev/null',
    'diff.relative=false',
    'diff.renames=true',
    'diff.srcPrefix=a/',
    'diff.submodule=short',
    'diff.suppressBlankEmpty=false',
    'safe.bareRepository=all',
  ].flatMap((setting) => ['-c', setting]),
]

/** Runs `git` with the fixed options before its arguments. */
export const fixedGit =
  (run: RunProcess): RunProcess =>
  (command, args, options) =>
    run(command, [...FIXED_OPTIONS, ...args], { timeoutMs: GIT_TIMEOUT_MS, ...options })

/** A command as code-reviewer's library calls it: stdout, or a rejection that names the failure. */
export async function commandOutput(
  run: RunProcess,
  command: string,
  args: string[],
): Promise<string> {
  const done = await run(command, args)
  if (done.code === 0) return done.stdout
  // `-C <tree>` comes first; the subcommand after it says what failed.
  const name = args[0] === '-C' ? args[2] : args[0]
  const detail = stripCredentials(done.stderr.trim()).text.slice(0, 200)
  throw new Error(`${command} ${name} exited ${done.code}: ${detail}`)
}

/** The start of each URL form that reaches a repository on GitHub. */
const GITHUB_URL = /^(https:\/\/([^/@]+@)?github\.com\/|(ssh:\/\/)?git@github\.com[:/])/i

/**
 * Refuses a checkout whose `origin` is another repository, such as a fork. The diff's base branch
 * is read from `origin`, so a fork that already holds some of the commits would hide them.
 */
export async function requireOrigin(
  git: RunProcess,
  tree: string,
  repository: string,
): Promise<void> {
  const url = (await commandOutput(git, 'git', ['-C', tree, 'remote', 'get-url', 'origin'])).trim()
  const name = url
    .replace(GITHUB_URL, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '')
  if (!GITHUB_URL.test(url) || name.toLowerCase() !== repository.toLowerCase()) {
    throw new Error(`the origin of ${tree} is not ${repository} on GitHub`)
  }
}

/** Where supervisor keeps its own bare clone of a repository that has no checkout here. */
export function cloneDir(env: Record<string, string | undefined>, repository: string): string {
  const cache = env.XDG_CACHE_HOME || join(homedir(), '.cache')
  return join(cache, 'supervisor', 'clones', `${repository.toLowerCase()}.git`)
}

/**
 * `git` for supervisor's own clone. The remote is given on each call instead of being stored, so
 * an interrupted first fetch leaves nothing to repair. It signs in as the `gh` login, and never
 * prompts.
 */
export const cloneGit = (run: RunProcess, repository: string): RunProcess => {
  const remote = [
    `remote.origin.url=https://github.com/${repository}.git`,
    'credential.https://github.com.helper=',
    'credential.https://github.com.helper=!gh auth git-credential',
    'credential.interactive=false',
  ].flatMap((setting) => ['-c', setting])
  return (command, args, options) => run(command, [...remote, ...args], options)
}
