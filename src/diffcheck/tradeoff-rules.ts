import { DOC_FILE } from './human-rules.js'
import { hit } from './compare.js'
import { MAX_LINE, longLineHit } from './secrets.js'
import { retryHits } from './retry-rules.js'
import { timeoutHits } from './timeout-rules.js'
import type { DiffFile, Hit } from './types.js'

/** Tests, test-runner configuration, CI files and package scripts: where a flake fix trades coverage. */
const SCOPE = [
  /(^|\/)(tests?|__tests__|specs?|e2e|integration|cypress|playwright)\//,
  /\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.(go|py)$|(^|\/)conftest\.py$/,
  /(^|\/)(vitest|jest|playwright|cypress|karma|wdio|mocha)[\w.-]*\.config\.\w+$|(^|\/)\.mocharc[\w.]*$|(^|\/)(pytest|tox)\.ini$/,
  /^\.github\/(workflows|actions)\/|^\.gitlab-ci\.ya?ml$|^\.circleci\//,
  /(^|\/)package\.json$/,
]

interface Rule {
  rule: string
  pattern: RegExp
}

const ADD_RULES: readonly Rule[] = [
  {
    rule: 'adds a skip',
    pattern:
      /\b(it|test|describe|suite|context)\.(skip|skipIf|todo|fixme|fails)\b|\b(xit|xtest|xdescribe|xcontext)\s*\(|@pytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.(skip|xfail)\s*\(|\bt\.Skip(f|Now)?\s*\(|@(Ignore|Disabled)\b|\[Fact\(.*\bSkip\s*=|#\[ignore\b|\bskip['"]?\s*:\s*(true|['"`])/,
  },
  {
    rule: 'serialises a suite',
    pattern:
      /--runInBand\b|--no-file-parallelism\b|--(max-?workers|workers|test-threads|max-?concurrency|jobs)[= ]1\b|\b(maxWorkers|workers|maxConcurrency|max_workers|numWorkers)['"]?\s*[:=]\s*['"]?1\b|\b(fileParallelism|fullyParallel)['"]?\s*[:=]\s*false\b|\bsingleThread['"]?\s*:\s*true\b|\bmode['"]?\s*:\s*['"]serial['"]|\bdescribe\.serial\b|\.serial\s*\(/,
  },
]

const TEST_FILE = new RegExp(`${SCOPE[0]!.source}|${SCOPE[1]!.source}`)

/** Every added retry, skip, serialisation and changed timeout not proved unraised, in test, CI and package files. */
export function tradeoffHits(files: readonly DiffFile[]): Hit[] {
  const hits: Hit[] = []
  for (const whole of files) {
    if (DOC_FILE.test(whole.path) || !SCOPE.some((pattern) => pattern.test(whole.path))) continue
    const long = whole.lines.filter((line) => line.text.length > MAX_LINE)
    hits.push(...long.map((line) => longLineHit('tradeoff', whole, line)))
    const file = { ...whole, lines: whole.lines.filter((line) => line.text.length <= MAX_LINE) }
    for (const line of file.lines.filter((entry) => entry.kind === 'add')) {
      for (const { rule, pattern } of ADD_RULES) {
        if (pattern.test(line.text)) hits.push(hit(rule, file, line))
      }
    }
    hits.push(...retryHits(file), ...timeoutHits(file, TEST_FILE.test(file.path)))
  }
  return hits
}
