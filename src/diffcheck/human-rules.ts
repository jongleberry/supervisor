import { isProtectedPath } from '../policy/protected.js'
import {
  MAX_LINE,
  PRIVATE_KEY,
  SECRET_ASSIGN,
  SECRET_LITERAL,
  SECRET_TOKEN,
  hitLine,
  longLineHit,
} from './secrets.js'
import { isInertFile } from './inert-paths.js'
import { isDependencyVersionBump, isLockfile } from './manifest.js'
import { movedLines } from './moves.js'
import { tempRmReader } from './temp-rm.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

export const DOC_FILE = /\.(md|mdx|txt|rst|adoc)$/i
const CI_FILE = /^\.github\/(workflows|actions)\/|^\.gitlab-ci\.ya?ml$|^\.circleci\//

/** `AGENTS.md` or `CLAUDE.md` in any directory: the user's own word is needed, though they are docs. */
const AGENT_FILE = /(^|\/)(AGENTS|CLAUDE)\.md$/

/** A class of path that always goes to a person, whatever the policy says. */
const PATH_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ['CI workflow', CI_FILE],
  ['release path', /(^|\/)(release|releases|publish)(\/|\.\w+$)/],
  ['signing path', /(^|\/)signing(\/|$)|(^|\/)(sign|codesign|notarize)\.\w+$/],
  ['key material', /\.(pem|key|p12|pfx|jks|keystore|gpg|asc)$/],
  ['secrets file', /(^|\/)\.env(\.(?!example$|sample$|template$)[\w.-]+)?$/],
  ['migration', /(^|\/)(migrations?|migrate)(\/|$)/],
  ['payments path', /(^|\/)(payments?|billing|stripe|refunds?)([/.]|$)/],
  ['privacy path', /(^|\/)(privacy|gdpr)([/.]|$)/i],
]

export interface ContentRule {
  rule: string
  /** `ci` limits the rule to CI files; `code` skips docs. */
  scope: 'ci' | 'code'
  pattern: RegExp
  /** A second pattern the same line must also match, so no pattern needs an unbounded run between two words. */
  also?: RegExp
  /** Whether a removed line counts too: dropping a lock or a permission changes what is held. */
  removed?: boolean
}

export const CONTENT_RULES: readonly ContentRule[] = [
  {
    rule: 'workflow permissions',
    scope: 'ci',
    pattern: /^\s*(-\s+)?permissions\s*:/,
    removed: true,
  },
  { rule: 'workflow permissions', scope: 'ci', pattern: /^\s+[\w-]+:\s*write\s*(#.*)?$/ },
  { rule: 'pull_request_target', scope: 'ci', pattern: /\bpull_request_target\b/ },
  {
    rule: 'secrets in a workflow',
    scope: 'ci',
    pattern: /\$\{\{\s*secrets\.|\bsecrets:\s*inherit\b/,
  },
  { rule: 'private key', scope: 'code', pattern: PRIVATE_KEY },
  { rule: 'secret token', scope: 'code', pattern: SECRET_TOKEN },
  { rule: 'secret literal', scope: 'code', pattern: SECRET_LITERAL },
  { rule: 'secret assignment', scope: 'code', pattern: SECRET_ASSIGN },
  {
    rule: 'lock or isolation level',
    scope: 'code',
    removed: true,
    pattern:
      /\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)\b|\bFOR\s+KEY\s+SHARE\b|\.for(NoKey)?(Update|Share)\(|\bSKIP\s+LOCKED\b|\bLOCK\s+TABLE\b|pg_(try_)?advisory_(xact_)?lock|\bISOLATION\s+LEVEL\b|\bisolationLevel\b/i,
  },
  {
    rule: 'irreversible delete',
    scope: 'code',
    pattern:
      /\bDROP\s+(TABLE|COLUMN|DATABASE|SCHEMA|INDEX|VIEW)\b|\bTRUNCATE\s+TABLE\b|\bTRUNCATE\s+(?:ONLY\s+)?(?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))*\s*(?:[;,'"`)*]|\b(?:CASCADE|RESTART|CONTINUE)\b|$)|\bDELETE\s+FROM\b|\brm\s+-[A-Za-z]*[rf]|\bgit\s+reset\s+--hard\b|\bgit\s+clean\s+-\w*f|\b(aws\s+s3\s+(rm|rb)|terraform\s+destroy|tofu\s+destroy|kubectl\s+delete|gh\s+(repo|release)\s+delete)\b/i,
  },
  {
    rule: 'irreversible delete',
    scope: 'code',
    pattern: /\bgit\s+push\b/,
    also: /--force\b|\s-f\b/,
  },
]

/** The line up to its ref (indent, list dash and action), then the commit SHA. */
const PINNED_USES = /^(\s*(?:-\s+)?uses:\s*[\w.-]+\/[\w./-]+)@([0-9a-f]{40})\s*(#.*)?$/
const WORKFLOW_FILE = /^\.github\/(workflows|actions)\//

/** Whether two lines are the same pinned `uses:` line, indent included, at different commits. */
function movesPin(from: string, to: string): boolean {
  const [, before, oldSha] = PINNED_USES.exec(from) ?? []
  const [, after, newSha] = PINNED_USES.exec(to) ?? []
  return before !== undefined && before === after && oldSha !== newSha
}

/**
 * A workflow edit that only moves existing actions to other SHA-pinned refs: every changed line is a
 * pinned `uses:` line, and within each run of changes the removed and added lines pair up in order
 * with the same indent and action name and a different SHA.
 */
export function isPinnedActionBump(file: DiffFile): boolean {
  if (file.status !== 'modified' || file.lines.length === 0) return false
  const blocks = Map.groupBy(file.lines, (line) => line.block)
  return [...blocks.values()].every((lines) => {
    const removed = lines.filter((line) => line.kind === 'remove')
    const added = lines.filter((line) => line.kind === 'add')
    return (
      removed.length === added.length &&
      removed.every((line, i) => movesPin(line.text, added[i]!.text))
    )
  })
}

/** Whether every changed file is a workflow or action file that only moves pinned actions. */
export function isPinnedActionsOnly(files: readonly DiffFile[]): boolean {
  return (
    files.length > 0 &&
    files.every((file) => WORKFLOW_FILE.test(file.path) && isPinnedActionBump(file))
  )
}

function pathHit(rule: string, file: string): Hit {
  return { check: 'always-human', rule, file, answer: 'escalate' }
}

function pathHits(file: DiffFile): Hit[] {
  const hits: Hit[] = []
  for (const path of new Set([file.path, file.oldPath])) {
    if (isProtectedPath(path)) hits.push(pathHit('policy or classifier file', file.path))
    if (AGENT_FILE.test(path)) hits.push(pathHit('agent instructions', file.path))
    if (DOC_FILE.test(path)) continue
    if (WORKFLOW_FILE.test(path) && isPinnedActionBump(file)) continue
    if (isLockfile(path) || isDependencyVersionBump(file)) continue
    for (const [rule, pattern] of PATH_RULES) {
      if (pattern.test(path)) hits.push(pathHit(rule, file.path))
    }
  }
  return hits
}

/**
 * A line moved within its own file is net zero for code rules, except secrets. A workflow line
 * (permissions, secrets) can change meaning by moving to another job, so CI rules always count it.
 */
const SECRET_RULES = new Set(['private key', 'secret token', 'secret literal', 'secret assignment'])

/** Code rules whose text can be inert test data; secrets, CI and path rules never are. */
const INERT_RULES = new Set(['lock or isolation level', 'irreversible delete'])

function contentHits(file: DiffFile): Hit[] {
  const withoutTempRm = tempRmReader(file)
  const moved: ReadonlySet<DiffLine> = movedLines(file)
  const ci = CI_FILE.test(file.path)
  const doc = DOC_FILE.test(file.path)
  const inert = isInertFile(file)
  const hits: Hit[] = []
  for (const entry of file.lines) {
    const sign = entry.kind === 'add' ? '+' : '-'
    if (entry.text.length > MAX_LINE) {
      if (!doc) hits.push(longLineHit('always-human', file, entry))
      continue
    }
    for (const { rule, scope, pattern, also, removed } of CONTENT_RULES) {
      if (scope === 'ci' ? !ci : doc) continue
      if (entry.kind === 'remove' && !removed) continue
      if (inert && INERT_RULES.has(rule)) continue
      if (moved.has(entry) && scope === 'code' && !SECRET_RULES.has(rule)) continue
      const matches = (text: string) => pattern.test(text) && (!also || also.test(text))
      if (!matches(entry.text)) continue
      if (rule === 'irreversible delete' && !matches(withoutTempRm(entry))) continue
      hits.push({
        check: 'always-human',
        rule,
        file: file.path,
        ...(file.oldPath !== file.path ? { oldFile: file.oldPath } : {}),
        answer: 'escalate',
        line: entry.line,
        text: `${sign}${hitLine(entry.text, 120)}`,
      })
    }
  }
  return hits
}

/** Every path and content rule the diff trips; one hit per rule and place. */
export function alwaysHumanHits(files: readonly DiffFile[]): Hit[] {
  const hits = files.flatMap((file) => [...pathHits(file), ...contentHits(file)])
  const seen = new Set<string>()
  return hits.filter((hit) => {
    const key = `${hit.rule}\0${hit.file}\0${hit.line ?? ''}\0${hit.text ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
