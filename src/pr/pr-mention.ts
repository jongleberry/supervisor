/**
 * Matches a reference to PR `pr` of `repository` in the text of a comment on an issue of `home`:
 * `owner/repo#N`, `owner/repo/pull/N`, or a bare `#N`, which names the PR only when the issue
 * lives in the same repository. References to other repositories' PRs do not match.
 */
export function prMention(repository: string, home: string, pr: number): RegExp {
  const own = repository.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const bare = home.toLowerCase() === repository.toLowerCase() ? '|(?<![\\w/])#' : ''
  return new RegExp(`(?:(?<![\\w.-])${own}(?:#|/pull/)${bare})${pr}\\b`, 'i')
}
