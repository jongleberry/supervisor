import type { RunProcess } from '../state/process.js'
import type { Surfaces } from './diff-surfaces.js'
import { FRAMEWORK_EXPORTS } from './framework-exports.js'
import { ghJson, ghJsonLines, PrToolError, runGh } from './gh-client.js'
import { issueKey, type Dispositions } from './issue-audit.js'

export const DEFAULT_STOPLIST = [
  'base',
  'common',
  'config',
  'constants',
  'core',
  'helper',
  'helpers',
  'index',
  'main',
  'shared',
  'types',
  'util',
  'utils',
]
const DEFAULT_TERM_LIMIT = 12
const SEARCH_LIMIT = 100
export const OVERSIZED_WARNING =
  'GitHub refused the oversized unified PR diff; supersession validation used files API metadata. Files whose patches GitHub omits skip removed-export content checks.'

export interface SupersessionHit {
  number: number
  title: string
  url: string
  term: string
}

/** Orders surfaces (file, export, route, script), then drops short, stoplisted and framework-export terms. */
export function buildSearchTerms(
  surfaces: Surfaces,
  options: { stoplist?: readonly string[]; limit?: number } = {},
): string[] {
  const stop = new Set((options.stoplist ?? DEFAULT_STOPLIST).map((s) => s.toLowerCase()))
  const seen = new Set<string>()
  const terms: string[] = []
  for (const term of [
    ...surfaces.files,
    ...surfaces.exports.filter((name) => !FRAMEWORK_EXPORTS.has(name)),
    ...surfaces.routes,
    ...surfaces.scripts,
  ]) {
    const bare = term.replace(/^"|"$/g, '')
    const key = term.toLowerCase()
    if (bare.length < 4 || stop.has(bare.toLowerCase()) || seen.has(key)) continue
    seen.add(key)
    terms.push(term)
  }
  return terms.slice(0, options.limit ?? DEFAULT_TERM_LIMIT)
}

/** One search per term, in order, so a hit keeps the first term that matched it. */
export async function searchIssues(
  run: RunProcess,
  repository: string,
  terms: readonly string[],
): Promise<{ hits: SupersessionHit[]; warnings: string[] }> {
  const hits = new Map<number, SupersessionHit>()
  const warnings: string[] = []
  for (const term of terms) {
    let raw: unknown
    try {
      raw = await ghJson(
        run,
        [
          'issue',
          'list',
          '--repo',
          repository,
          '--search',
          term,
          '--state',
          'open',
          '--json',
          'number,title,url',
          '--limit',
          String(SEARCH_LIMIT),
        ],
        'issue list',
      )
    } catch (error) {
      // One failed term keeps the hits of the others; the missing term is a warning.
      warnings.push(`The open-issue search for "${term}" failed: ${(error as Error).message}`)
      continue
    }
    const items = Array.isArray(raw) ? raw : []
    if (items.length >= SEARCH_LIMIT) {
      warnings.push(
        `The open-issue search for "${term}" returned ${SEARCH_LIMIT} results and was truncated; issues past the first ${SEARCH_LIMIT} were not checked.`,
      )
    }
    for (const item of items) {
      const { number, title, url } = item as Record<string, unknown>
      if (typeof number === 'number' && !hits.has(number)) {
        hits.set(number, { number, title: String(title), url: String(url), term })
      }
    }
  }
  return { hits: [...hits.values()], warnings }
}

/** Hits that the description neither closes nor marks keep-open. */
export function supersessionErrors(
  hits: readonly SupersessionHit[],
  dispositions: Dispositions,
  repository: string,
): string[] {
  return hits
    .filter((hit) => {
      const key = issueKey(repository, hit.number)
      return !dispositions.closes.has(key) && !dispositions.keepOpen.has(key)
    })
    .map(
      (hit) =>
        `#${hit.number} ("${hit.title}") matches removed surface "${hit.term}" and may be superseded by this PR. Add "Closes #${hit.number}" if this PR resolves it, or <!-- issue-audit: keep-open #${hit.number} because <classification>: <reason> --> if it should stay open.`,
    )
}

/** Reads the diff of a PR; falls back to files API metadata when GitHub refuses a large diff. */
export async function readPrDiff(
  run: RunProcess,
  repository: string,
  pr: number,
): Promise<{ diff: string; warnings: string[] }> {
  try {
    const diff = await runGh(
      run,
      ['api', `repos/${repository}/pulls/${pr}`, '-H', 'Accept: application/vnd.github.diff'],
      'api pull diff',
    )
    return { diff, warnings: [] }
  } catch (error) {
    const fallback = error instanceof PrToolError && error.code === 'gh-failed'
    if (!fallback) throw error
  }
  const files = await ghJsonLines(
    run,
    [
      'api',
      '--paginate',
      `repos/${repository}/pulls/${pr}/files`,
      '--jq',
      '.[] | {filename, status, previous_filename, patch}',
    ],
    'api pull files',
  )
  const diff = files.map((f) => {
    const from = typeof f.previous_filename === 'string' ? f.previous_filename : String(f.filename)
    const extra =
      f.status === 'removed'
        ? 'deleted file mode 100644\n'
        : f.status === 'renamed'
          ? `rename from ${from}\n`
          : ''
    const patch = typeof f.patch === 'string' ? `@@ -1 +1 @@\n${f.patch}\n` : ''
    return `diff --git a/${from} b/${String(f.filename)}\n${extra}${patch}`
  })
  return { diff: diff.join(''), warnings: [OVERSIZED_WARNING] }
}
