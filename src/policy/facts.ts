import type { AlwaysHumanExclusion } from '../diffcheck/index.js'
import type { RunProcess } from '../state/process.js'
import { pullReviews } from './classify-gh.js'
import { mapFinalReview } from './code-review.js'
import { accountName, commitSha, count, FactsError, ghObjects, text } from './facts-gh.js'
import { readDiffFindings } from './facts-diff.js'
import { collectReadiness, type Readiness, type ShepherdStatus } from './facts-readiness.js'
import { collectTeams } from './facts-teams.js'
import { collectWriters } from './facts-writers.js'
import { summarizeHit, type UncertainHit } from './hit-classifier.js'
import type { ClassifierResult, EvaluationFacts, EvaluationInput } from './types.js'

/** The files endpoint lists at most this many files, and says nothing when it stops. */
const MAX_FILES = 3000

const PULL_JQ =
  '{head: .head.sha, base: .base.ref, user: (.user | {login, type}), ' +
  'additions, deletions, files: .changed_files, commits, state, draft, ' +
  'archived: .base.repo.archived}'
/** The closing read: the head, and whether the repository was archived while facts were read. */
const AFTER_JQ = '{head: .head.sha, archived: .base.repo.archived}'
const FILES_JQ = '.[] | {filename, previous: .previous_filename, status}'
const COMMITS_JQ = '.[] | {sha, author: (.author | {login, type})}'
/** Bodies are read only to map a final review, which needs the marker in one. */
const REVIEWS_JQ = '.[] | {user: (.user | {login, type}), state, commit: .commit_id}'
const REVIEWS_WITH_BODY_JQ =
  '.[] | {user: (.user | {login, type}), state, commit: .commit_id, body}'
/** A `COMMENTED` or `PENDING` review leaves a reviewer's earlier decision standing. */
const DECIDING_STATES = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'])

/**
 * A pull request's facts as `supervisor policy check --input` reads them, plus what the policy
 * does not judge: the head they describe, whether pr-shepherd would merge it, and reasons this head cannot merge.
 */
export interface PullFacts extends EvaluationInput {
  pull: { repository: string; number: number; head: string }
  readiness: Readiness
  blockers: string[]
  /** Diff hits a classifier is asked about; none when the diff has a blocker. */
  uncertainHits?: UncertainHit[]
  /** Always-human hits that a configured exclusion dropped, one line each, for a person to audit. */
  excludedHits?: string[]
}

export interface CollectOptions {
  /** Each `<org>/<team>` the policy names. */
  teams: string[]
  /** Whether the policy names `writers`: then each comparable account's permission is read. */
  writers?: boolean
  classifiers?: Record<string, ClassifierResult>
  /**
   * Maps `claude/code_review` from the final review of the head by this account, from the same
   * reviews that `approvedBy` is read from, so the two never disagree.
   */
  reviewer?: string
  /** Asks pr-shepherd whether the head can merge. */
  status: ShepherdStatus
  /** A checkout of the repository, where pr-shepherd reads its config. */
  cwd: string
  /** The config's carve-outs for always-human content rules; they apply to this repository only. */
  alwaysHumanExclusions?: readonly AlwaysHumanExclusion[]
}

function changedFiles(files: Array<Record<string, unknown>>): string[] {
  const names = new Set<string>()
  for (const file of files) {
    names.add(text(file.filename, 'file name'))
    if (file.previous !== null) names.add(text(file.previous, 'previous file name'))
  }
  return [...names]
}

/** Each reviewer whose latest decision is an approval of this head. */
function approvers(reviews: Array<Record<string, unknown>>, head: string): string[] {
  const latest = new Map<string, boolean>()
  for (const review of reviews) {
    const reviewer = accountName(review.user)
    if (reviewer === undefined || !DECIDING_STATES.has(review.state as string)) continue
    latest.set(reviewer, review.state === 'APPROVED' && review.commit === head)
  }
  return [...latest].filter(([, approved]) => approved).map(([reviewer]) => reviewer)
}

/** The given classifier results, with `claude/code_review` mapped from the one read of the reviews. */
function withCodeReview(
  options: CollectOptions,
  reviews: Array<Record<string, unknown>>,
  head: string,
) {
  if (!options.reviewer) return options.classifiers
  const mapped = mapFinalReview(pullReviews(reviews), head, options.reviewer)
  if (typeof mapped === 'string') return options.classifiers
  return { ...options.classifiers, 'claude/code_review': mapped }
}

export async function collectPullFacts(
  run: RunProcess,
  repository: string,
  number: number,
  options: CollectOptions,
): Promise<PullFacts> {
  const endpoint = `repos/${repository}/pulls/${number}`
  const [pull] = await ghObjects(run, endpoint, PULL_JQ)
  if (!pull) throw new FactsError(`gh api ${endpoint} printed nothing`)
  const head = commitSha(pull.head, 'head SHA')
  const openedBy = accountName(pull.user)
  if (openedBy === undefined) throw new FactsError('GitHub returned no pull request author')
  const blockers: string[] = []
  if (pull.state !== 'open') blockers.push('The pull request is not open')
  if (pull.draft !== false) blockers.push('The pull request is a draft')
  if (pull.archived === true) blockers.push(`The repository ${repository} is archived`)

  const fileCount = count(pull.files, 'file count')
  if (fileCount >= MAX_FILES) {
    throw new FactsError(
      `${repository}#${number} changes ${fileCount} files and the API lists at most ` +
        `${MAX_FILES}: the list would be partial, so nothing is evaluated`,
    )
  }
  const files = await ghObjects(run, `${endpoint}/files?per_page=100`, FILES_JQ, true)
  if (files.length !== fileCount) {
    throw new FactsError(`GitHub listed ${files.length} of ${fileCount} changed files`)
  }
  const found = await readDiffFindings(run, repository, number, {
    repository,
    exclusions: options.alwaysHumanExclusions ?? [],
  })
  blockers.push(...found.blockers)
  const commitCount = count(pull.commits, 'commit count')
  const commits = await ghObjects(run, `${endpoint}/commits?per_page=100`, COMMITS_JQ, true)
  if (commits.length !== commitCount) {
    throw new FactsError(`GitHub listed ${commits.length} of ${commitCount} commits`)
  }
  const authors = new Set([openedBy])
  let everyAuthorKnown = true
  for (const commit of commits) {
    const author = accountName(commit.author)
    if (author !== undefined) {
      authors.add(author)
      continue
    }
    everyAuthorKnown = false
    const sha = commitSha(commit.sha, 'commit SHA').slice(0, 12)
    blockers.push(`Commit ${sha} has an author with no GitHub login`)
  }
  const reviewsJq = options.reviewer ? REVIEWS_WITH_BODY_JQ : REVIEWS_JQ
  const reviews = await ghObjects(run, `${endpoint}/reviews?per_page=100`, reviewsJq, true)

  const facts: EvaluationFacts = {
    filesChanged: files.length,
    filesAdded: files.filter((file) => file.status === 'added').length,
    filesRemoved: files.filter((file) => file.status === 'removed').length,
    diffLines: count(pull.additions, 'addition count') + count(pull.deletions, 'deletion count'),
    openedBy,
    // With an author unknown the list is left out: the evaluator then cannot decide a
    // condition on `pr/authors`, instead of deciding it on a partial list.
    ...(everyAuthorKnown ? { authors: [...authors] } : {}),
    approvedBy: approvers(reviews, head),
    base: text(pull.base, 'base branch'),
    repository,
  }
  if (options.teams.length > 0) facts.teams = await collectTeams(run, options.teams)
  if (options.writers) {
    const accounts = [openedBy, ...authors, ...approvers(reviews, head)]
    facts.writers = await collectWriters(run, repository, accounts)
  }
  const classifiers = withCodeReview(options, reviews, head)
  const readiness = await collectReadiness(options.status, repository, number, head, options.cwd)

  const [after] = await ghObjects(run, endpoint, AFTER_JQ)
  if (after?.head !== head) {
    throw new FactsError(`${repository}#${number} got a new head while its facts were read`)
  }
  // Archiving mid-collection must still block, but only once.
  if (after.archived === true && pull.archived !== true) {
    blockers.push(`The repository ${repository} is archived`)
  }
  return {
    changedFiles: changedFiles(files),
    facts,
    ...(classifiers ? { classifiers } : {}),
    pull: { repository, number, head },
    readiness,
    blockers,
    ...(found.excluded.length > 0 ? { excludedHits: found.excluded } : {}),
    ...(found.uncertain.length > 0 ? { uncertainHits: found.uncertain.map(summarizeHit) } : {}),
  }
}
