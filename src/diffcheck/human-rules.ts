import { isProtectedPath } from '../policy/protected.js'
import type { DiffFile, Hit } from './types.js'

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

interface ContentRule {
  rule: string
  /** `ci` limits the rule to CI files; `code` skips docs. */
  scope: 'ci' | 'code'
  pattern: RegExp
  /** Whether a removed line counts too: dropping a lock or a permission changes what is held. */
  removed?: boolean
}

const CONTENT_RULES: readonly ContentRule[] = [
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
  { rule: 'private key', scope: 'code', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    rule: 'secret token',
    scope: 'code',
    pattern:
      /\b(gh[pousr]_[A-Za-z0-9]{36,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|sk_live_\w{16,})/,
  },
  {
    rule: 'secret literal',
    scope: 'code',
    pattern: /\b(secret|password|passwd|api[_-]?key|token)\w*\s*[:=]\s*['"][^'"\s]{12,}['"]/i,
  },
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
      /\bDROP\s+(TABLE|COLUMN|DATABASE|SCHEMA|INDEX|VIEW)\b|\bTRUNCATE\s+TABLE\b|\bDELETE\s+FROM\b|\brm\s+-\w*[rf]\w*\s|\bgit\s+push\b.*(--force\b|\s-f\b)|\bgit\s+reset\s+--hard\b|\bgit\s+clean\s+-\w*f|\b(aws\s+s3\s+(rm|rb)|terraform\s+destroy|tofu\s+destroy|kubectl\s+delete|gh\s+(repo|release)\s+delete)\b/i,
  },
]

const PINNED_USES = /^\s*(-\s+)?uses:\s*([\w.-]+\/[\w./-]+)@[0-9a-f]{40}\s*(#.*)?$/

/** The action names a file's pinned `uses:` lines of one kind move, or undefined when any line is something else. */
function usesNames(file: DiffFile, kind: 'add' | 'remove'): string | undefined {
  const names: string[] = []
  for (const line of file.lines.filter((entry) => entry.kind === kind)) {
    const match = PINNED_USES.exec(line.text)
    if (!match) return undefined
    names.push(match[2]!)
  }
  return names.sort().join(' ')
}

/** A workflow edit that only moves existing actions to other SHA-pinned refs, adding and removing none. */
export function isPinnedActionBump(file: DiffFile): boolean {
  if (file.status !== 'modified' || file.lines.length === 0) return false
  const added = usesNames(file, 'add')
  return added !== undefined && added !== '' && added === usesNames(file, 'remove')
}

function pathHit(rule: string, file: string): Hit {
  return { check: 'always-human', rule, file }
}

function pathHits(file: DiffFile): Hit[] {
  const hits: Hit[] = []
  for (const path of new Set([file.path, file.oldPath])) {
    if (isProtectedPath(path)) hits.push(pathHit('policy or classifier file', file.path))
    if (AGENT_FILE.test(path)) hits.push(pathHit('agent instructions', file.path))
    if (DOC_FILE.test(path)) continue
    for (const [rule, pattern] of PATH_RULES) {
      const skip = pattern === CI_FILE && isPinnedActionBump(file)
      if (pattern.test(path) && !skip) hits.push(pathHit(rule, file.path))
    }
  }
  return hits
}

function contentHits(file: DiffFile): Hit[] {
  const ci = CI_FILE.test(file.path)
  const doc = DOC_FILE.test(file.path)
  const hits: Hit[] = []
  for (const entry of file.lines) {
    for (const { rule, scope, pattern, removed } of CONTENT_RULES) {
      if (scope === 'ci' ? !ci : doc) continue
      if (entry.kind === 'remove' && !removed) continue
      if (!pattern.test(entry.text)) continue
      const sign = entry.kind === 'add' ? '+' : '-'
      hits.push({
        check: 'always-human',
        rule,
        file: file.path,
        line: entry.line,
        text: `${sign}${entry.text.trim().slice(0, 120)}`,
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
