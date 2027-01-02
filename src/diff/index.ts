import { getDiff } from '@jongleberry/code-reviewer/pr'
import type { RunProcess } from '../lib/process.js'
import { cloneDir, cloneGit, commandOutput, fixedGit, requireOrigin } from './git.js'

export {
  runProcess,
  type ProcessOptions,
  type ProcessResult,
  type RunProcess,
} from '../lib/process.js'
export { fixedGit } from './git.js'

const GH_TIMEOUT_MS = 120_000

export interface PullDiffRequest {
  repository: string
  pr: number
  env: Record<string, string | undefined>
  /** A checkout of the repository. Commits are fetched into it; nothing is checked out. */
  repoDir?: string | undefined
  /** The head the caller decided on; a diff of any other head is refused. */
  head?: string
}

export interface PullDiff {
  diff: string
  baseSha: string
  headSha: string
  /** The repository the diff was read in, which holds both commits. */
  tree: string
}

/** The one GitHub read the library needs: which commits the pull request compares. */
const pullOnlyGh = (run: RunProcess) => async (args: string[]) => {
  if (args[0] !== 'pr' || args[1] !== 'view') {
    throw new Error('supervisor reads diffs only from local Git')
  }
  return await commandOutput(
    (command, rest) => run(command, rest, { timeoutMs: GH_TIMEOUT_MS }),
    'gh',
    args,
  )
}

async function diffIn(
  run: RunProcess,
  git: RunProcess,
  tree: string,
  { repository, pr }: PullDiffRequest,
): Promise<PullDiff> {
  const { patch, baseSha, headSha } = await getDiff({
    repo: repository,
    pr,
    tree,
    gh: pullOnlyGh(run),
    git: (args) => commandOutput(git, 'git', args),
  })
  return { diff: patch!, baseSha, headSha, tree }
}

async function diffInClone(run: RunProcess, request: PullDiffRequest): Promise<PullDiff> {
  const tree = cloneDir(request.env, request.repository)
  const git = cloneGit(fixedGit(run), request.repository)
  // Creates the clone the first time, and changes nothing after that.
  await commandOutput(git, 'git', ['init', '--quiet', '--bare', '--template=', tree])
  return await diffIn(run, git, tree, request)
}

async function diffAnywhere(run: RunProcess, request: PullDiffRequest): Promise<PullDiff> {
  if (request.repoDir === undefined) return await diffInClone(run, request)
  let problem: string
  try {
    await requireOrigin(fixedGit(run), request.repoDir, request.repository)
    return await diffIn(run, fixedGit(run), request.repoDir, request)
  } catch (err) {
    problem = (err as Error).message
  }
  try {
    return await diffInClone(run, request)
  } catch (err) {
    throw new Error(`${(err as Error).message} The checkout failed first: ${problem}`, {
      cause: err,
    })
  }
}

/**
 * A pull request's whole diff, read with local Git and never from GitHub's diff API, which refuses
 * more than 300 files. It uses the checkout when there is one, and supervisor's own clone when
 * there is none, its origin is another repository, or Git fails in it. Nothing from the pull
 * request is checked out or run.
 */
export async function readPullDiff(run: RunProcess, request: PullDiffRequest): Promise<PullDiff> {
  const found = await diffAnywhere(run, request)
  const name = `${request.repository}#${request.pr}`
  if (request.head !== undefined && found.headSha !== request.head) {
    throw new Error(`${name} got a new head while its diff was read`)
  }
  return found
}

/**
 * The diff for a check that decides something. One with no changes is refused, because checks that
 * read nothing would report that they found nothing.
 */
export async function readChangedDiff(run: RunProcess, request: PullDiffRequest): Promise<string> {
  const { diff } = await readPullDiff(run, request)
  if (diff.trim() === '') {
    throw new Error(`Git found no diff for ${request.repository}#${request.pr}`)
  }
  return diff
}
