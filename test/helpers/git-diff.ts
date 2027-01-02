import type { ProcessResult } from '../../src/state/process.js'
import type { GhRouteHandler } from './pr.js'

export const BASE = 'c'.repeat(40)
export const MERGE_BASE = 'd'.repeat(40)

interface FakeDiff {
  head: string
  diff: string
  /** Makes each read of the diff exit with this code. */
  diffCode?: number
  base?: string
  mergeBase?: string
  /** A file at a commit, as `git show` reads it. */
  file?: (ref: string, path: string) => ProcessResult | undefined
  /** The repository the checkout's origin names. */
  repository?: string
}

/** The subcommands of a diff read that print nothing. */
const SILENT = ['init', 'fetch', 'cat-file']

const answer = (stdout: string, code = 0, stderr = ''): ProcessResult => ({ code, stdout, stderr })

/** A `git` call without the global options in front of its subcommand. */
export function gitCommand(args: string[]): string[] {
  let at = 0
  while (args[at]!.startsWith('-')) at += args[at] === '-c' || args[at] === '-C' ? 2 : 1
  return args.slice(at)
}

/** Answers what reading a pull request's diff runs; undefined for any other command. */
export function diffReply(
  command: string,
  args: string[],
  {
    head,
    diff,
    diffCode,
    base = BASE,
    mergeBase = MERGE_BASE,
    file,
    repository = 'example-org/example-repo',
  }: FakeDiff,
): ProcessResult | undefined {
  if (command === 'gh') {
    if (
      args[0] !== 'pr' ||
      args[1] !== 'view' ||
      !args.includes('baseRefOid,baseRefName,headRefOid')
    )
      return undefined
    return answer(JSON.stringify({ baseRefOid: base, baseRefName: 'main', headRefOid: head }))
  }
  const [name, ...rest] = gitCommand(args)
  if (name === 'rev-parse') return answer(`${base}\n`)
  if (name === 'merge-base') {
    // The base branch does not hold the head: the pull request is not merged.
    if (rest[0] === '--is-ancestor') return answer('', rest[1] === head ? 1 : 0)
    return answer(`${mergeBase}\n`)
  }
  if (name === 'diff') {
    if (rest.includes('--numstat')) return answer('')
    return diffCode ? answer('', diffCode, 'fatal: bad object') : answer(diff)
  }
  if (name === 'ls-tree') {
    const path = rest.at(-1)!
    const found = file!(rest.at(-3)!, path)
    if (found && found.code !== 0) return found
    return answer(found === undefined ? '' : `${path}\n`)
  }
  if (name === 'show') {
    const [ref, path] = rest[0]!.split(':') as [string, string]
    return file!(ref, path)
  }
  if (name === 'remote' && rest[0] === 'get-url')
    return answer(`https://github.com/${repository}.git\n`)
  return SILENT.includes(name!) ? answer('') : undefined
}

/** A handler that answers the reads of a pull request's diff, and passes on every other command. */
export const withDiff =
  (diff: ProcessResult, handler: GhRouteHandler): GhRouteHandler =>
  (args, command) =>
    diffReply(command, args, { head: 'h1', diff: diff.stdout, diffCode: diff.code }) ??
    handler(args, command)
