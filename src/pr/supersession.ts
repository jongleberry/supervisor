import type { RunProcess } from '../state/process.js'
import { removedScripts, type Surfaces } from './diff-surfaces.js'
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
export const OVERSIZED_WARNING =
  'GitHub refused the oversized unified PR diff; supersession validation used files API metadata. Files whose patches GitHub omits skip removed-export content checks.'

export interface SupersessionHit {
  number: number
  title: string
  url: string
  term: string
}

/** Orders surfaces (file, export, route, script), then drops short and stoplisted terms. */
export function buildSearchTerms(
  surfaces: Surfaces,
  options: { stoplist?: readonly string[]; limit?: number } = {},
): string[] {
  const stop = new Set((options.stoplist ?? DEFAULT_STOPLIST).map((s) => s.toLowerCase()))
  const seen = new Set<string>()
  const terms: string[] = []
  for (const term of [
    ...surfaces.files,
    ...surfaces.exports,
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
): Promise<SupersessionHit[]> {
  const hits = new Map<number, SupersessionHit>()
  for (const term of terms) {
    const raw = await ghJson(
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
        '10',
      ],
      'issue list',
    )
    for (const item of Array.isArray(raw) ? raw : []) {
      const { number, title, url } = item as Record<string, unknown>
      if (typeof number === 'number' && !hits.has(number)) {
        hits.set(number, { number, title: String(title), url: String(url), term })
      }
    }
  }
  return [...hits.values()]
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

async function readFileAt(run: RunProcess, repo: string, path: string, ref: string) {
  try {
    return await runGh(
      run,
      [
        'api',
        `repos/${repo}/contents/${path}?ref=${ref}`,
        '-H',
        'Accept: application/vnd.github.raw',
      ],
      'api contents',
    )
  } catch {
    return ''
  }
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
    if (!(error instanceof PrToolError) || error.code !== 'gh-failed') throw error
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

/** Adds scripts removed from changed package.json files, read at the PR base and head. */
export async function withRemovedScripts(
  run: RunProcess,
  repository: string,
  pr: number,
  surfaces: Surfaces,
): Promise<Surfaces> {
  if (surfaces.packageJsons.length === 0) return surfaces
  const raw = await ghJson(
    run,
    ['api', `repos/${repository}/pulls/${pr}`, '--jq', '{base: .base.sha, head: .head.sha}'],
    'api pull refs',
  )
  const { base, head } = raw as { base: string; head: string }
  const scripts: string[] = []
  for (const path of surfaces.packageJsons) {
    scripts.push(
      ...removedScripts(
        await readFileAt(run, repository, path, base),
        await readFileAt(run, repository, path, head),
      ),
    )
  }
  return { ...surfaces, scripts }
}
