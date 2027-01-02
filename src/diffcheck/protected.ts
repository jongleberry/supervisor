import { matchesRulePaths } from '../lib/glob.js'

/**
 * Files that decide what may merge or what a review sees, as Claude Approvals protects them: policy
 * files (the product's and the supervisor's), classifier definitions, `.gitattributes` and
 * `.gitmodules`, at any depth, and the root `REVIEW.md`. The product also protects symlinks and
 * submodules, which a path cannot tell; the supervisor does not.
 */
export const PROTECTED_PATHS: readonly string[] = [
  '**/.supervisor/approvals.yml',
  '**/.supervisor/approvals.yaml',
  '**/.claude/approvals.yml',
  '**/.claude/approvals.yaml',
  '**/.claude/classifiers/**',
  '**/.gitattributes',
  '**/.gitmodules',
  'REVIEW.md',
]

export function isProtectedPath(filePath: string): boolean {
  let end = filePath.length
  while (filePath[end - 1] === '/') end -= 1
  return matchesRulePaths(filePath.slice(0, end).replace(/^\/+/, ''), [...PROTECTED_PATHS])
}
