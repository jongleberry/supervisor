import { accountName, commitSha } from '../lib/gh-api.js'

/**
 * The commits read: the author as GitHub maps the commit's author email to a login, the login of
 * the commit's committer, and whether GitHub verified the commit's signature. The author and
 * committer are text that whoever pushes the commit writes, so a bot's name in them proves
 * nothing; only a signature GitHub verified does.
 */
export const COMMITS_JQ =
  '.[] | {sha, author: (.author | {login, type}), committer: .committer.login, ' +
  'verified: .commit.verification.verified}'

/** The committer GitHub records when it signs a commit itself, as for a Dependabot update. */
const GITHUB_SIGNER = 'web-flow'

export interface CommitAuthors {
  /** Each author the policy can name; a commit whose author is unknown adds none. */
  authors: string[]
  /** One line per commit whose author is unknown or is an unverified bot. */
  blockers: string[]
}

/**
 * A bot counts as a commit's author only when GitHub verified the commit's signature and the
 * committer is GitHub's own `web-flow` or the bot itself. Anyone with push access can write a
 * bot's name and email into a commit's author, so an unsigned commit that claims one is unknown.
 * A person's commit counts as it is: most are unsigned.
 */
function verifiedAuthor(commit: Record<string, unknown>): string | undefined {
  const author = accountName(commit.author)
  if (author === undefined || !author.startsWith('bot:')) return author
  if (commit.verified !== true) return undefined
  const committer = accountName({ login: commit.committer, type: 'User' })
  return commit.committer === GITHUB_SIGNER || committer === author ? author : undefined
}

export function commitAuthors(commits: Array<Record<string, unknown>>): CommitAuthors {
  const authors: string[] = []
  const blockers: string[] = []
  for (const commit of commits) {
    const author = verifiedAuthor(commit)
    if (author !== undefined) {
      authors.push(author)
      continue
    }
    const sha = commitSha(commit.sha, 'commit SHA').slice(0, 12)
    const claimed = accountName(commit.author)
    blockers.push(
      claimed === undefined
        ? `Commit ${sha} has an author with no GitHub login`
        : `Commit ${sha} claims bot author ${claimed} but GitHub does not verify its signature`,
    )
  }
  return { authors, blockers }
}
