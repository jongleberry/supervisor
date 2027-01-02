import { readFile } from 'node:fs/promises'
import { checkoutFromConfig } from '../config/policy.js'
import { readChangedDiff, type PullDiffRequest } from '../diff/index.js'
import { PULL_NUMBER, REPOSITORY } from '../lib/gh-api.js'
import type { CliIo } from './run.js'

export interface PullTarget {
  repository: string
  number: number
}

/** What a diff command reads: a pull request, or a unified diff on disk. */
export type DiffTarget = PullTarget | { file: string }

/** The pull request the positional arguments name, or the usage error to print. */
export function pullTarget(positionals: readonly string[], expected: string): PullTarget | string {
  const [repository, number, ...extra] = positionals
  if (repository === undefined || number === undefined || extra.length > 0) return expected
  if (!REPOSITORY.test(repository)) return `'${repository}' must look like <owner>/<repo>.`
  if (!PULL_NUMBER.test(number)) return `'${number}' must be a pull request number.`
  return { repository, number: Number(number) }
}

/** The target of a command that takes a pull request or `--diff <file>`. */
export function diffTarget(
  positionals: readonly string[],
  file: string | undefined,
): DiffTarget | string {
  if (file === undefined) {
    return pullTarget(positionals, 'Expected <owner>/<repo> <pr>, or --diff <file>.')
  }
  if (positionals.length > 0) return '--diff cannot be combined with <owner>/<repo> <pr>.'
  return { file }
}

/** How to read a pull request's diff: in its configured checkout, when there is one. */
export async function pullRequestOf(target: PullTarget, io: CliIo): Promise<PullDiffRequest> {
  const { repository, number: pr } = target
  // The config only says where to read: without it, supervisor's own clone gives the same diff.
  const repoDir = await checkoutFromConfig(io.env, process.cwd(), repository).catch(() => undefined)
  return { repository, pr, repoDir, env: io.env }
}

/** The target's diff; an empty one is refused, because a check of it would find nothing. */
export async function readTarget(target: DiffTarget, io: CliIo): Promise<string> {
  if (!('file' in target)) {
    return await readChangedDiff(io.runProcess, await pullRequestOf(target, io))
  }
  const diff = await readFile(target.file, 'utf8')
  if (diff.trim() === '') throw new Error(`${target.file} is empty, so no diff was checked.`)
  return diff
}
