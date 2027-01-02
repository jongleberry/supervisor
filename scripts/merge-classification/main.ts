import type { AlwaysHumanRequirement } from '../../src/config/types.js'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { EXAMPLE_ALWAYS_HUMAN } from '../../src/policy/always-human.js'
import { discoverPolicies } from '../../src/policy/discover.js'
import type { PolicyFile } from '../../src/policy/types.js'
import { classifyCase, summarize } from './classify.js'
import { loadCorpus } from './corpus.js'
import { isConsumerRun, mapReviewer, parseOptions, USAGE } from './options.js'
import {
  formatCsv,
  formatReadmeBlock,
  formatRunReport,
  parseCsv,
  replaceReadmeBlock,
  toCsvRows,
} from './report.js'

const path = (relative: string) => fileURLToPath(new URL(`../../${relative}`, import.meta.url))

export const POLICY_DIR = path('evals/merge-classification/policy')
export const CORPUS_DIR = path('evals/merge-classification/corpus')
export const CSV_PATH = path('evals/merge-classification/cases.csv')
export const README_PATH = path('evals/README.md')

/** The reference policy is a supervisor policy: it uses `pr/repository`. */
export async function loadReferencePolicy(
  dir = POLICY_DIR,
  floor: readonly AlwaysHumanRequirement[] = EXAMPLE_ALWAYS_HUMAN,
): Promise<PolicyFile[]> {
  return await discoverPolicies(dir, { supervisorPolicy: true, requiredAlwaysHuman: floor })
}

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: path('.'), encoding: 'utf8' }).trim()

function currentCommit(): string {
  const sha = git('rev-parse', '--short', 'HEAD')
  const measured = ['src/policy', 'scripts', 'evals/merge-classification/policy']
  const dirty = git('status', '--porcelain', '--', ...measured, CORPUS_DIR) !== ''
  return dirty ? `${sha}+dirty` : sha
}

export async function main(args: string[], stdout: (text: string) => void): Promise<number> {
  const options = await parseOptions(args, process.cwd())
  if (!options) {
    stdout(USAGE)
    return 2
  }
  const { priority } = options
  const policies = await loadReferencePolicy(options.policyDir, options.floor)
  const corpus = mapReviewer(await loadCorpus(CORPUS_DIR), options.reviewer)
  const cases = priority ? corpus.filter((c) => c.priority === priority) : corpus
  const results = cases.map((c) => classifyCase(policies, c))
  const summary = summarize(results)
  stdout(formatRunReport(results, summary))

  if (isConsumerRun(options)) {
    stdout('Consumer policy run: cases.csv and evals/README.md were not rewritten.\n')
  } else if (priority) {
    stdout('Filtered run: cases.csv and evals/README.md were not rewritten.\n')
  } else {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const run = { date, commit: currentCommit() }
    await writeFile(CSV_PATH, formatCsv(toCsvRows(results, run)))
    const rows = parseCsv(await readFile(CSV_PATH, 'utf8'))
    const readme = await readFile(README_PATH, 'utf8')
    await writeFile(README_PATH, replaceReadmeBlock(readme, formatReadmeBlock(rows)))
  }
  return summary.falseMerges.length > 0 ? 1 : 0
}
