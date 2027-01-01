import { DOC_FILE } from './human-rules.js'
import { isFixturePath } from './inert-paths.js'
import { MAX_LINE, longLineHit } from './secrets.js'
import { removalHits } from './removal-rules.js'
import { retryHits } from './retry-rules.js'
import { sectionsOf } from './parse.js'
import { runHits } from './run-rules.js'
import { isReadByLine, settingsFileHits } from './settings-file.js'
import { timeoutHits } from './timeout-rules.js'
import type { DiffFile, Hit } from './types.js'

/** Tests, test-runner configuration, CI files and package scripts: where a flake fix trades coverage. */
const SCOPE = [
  /(^|\/)(tests?|__tests__|specs?|e2e|integration|cypress|playwright)\//,
  /\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.(go|py)$|(^|\/)conftest\.py$/,
  /(^|\/)(vitest|jest|playwright|cypress|karma|wdio|mocha)[\w.-]*\.config\.\w+$|(^|\/)\.mocharc[\w.]*$|(^|\/)(pytest|tox)\.ini$/,
  /^\.github\/(workflows|actions)\/|^\.gitlab-ci\.ya?ml$|^\.circleci\//,
  /(^|\/)(package\.json|pyproject\.toml|setup\.cfg)$/,
]

const TEST_FILE = new RegExp(`${SCOPE[0]!.source}|${SCOPE[1]!.source}`)
/** Where an exclude leaves tests out: configuration and scripts, and `conftest.py`, not a test's own source. */
const EXCLUDABLE = (path: string) => !TEST_FILE.test(path) || /(^|\/)conftest\.py$/.test(path)

/**
 * Every added retry, skip, exclusion, serialisation and changed timeout not proved unraised, in test, CI and
 * package files. A file no grammar reads is asked about as a whole instead.
 */
export function tradeoffHits(files: readonly DiffFile[], diff: string): Hit[] {
  // A docs file is not a test, so a test deleted or renamed to a docs path is removed. This runs
  // before the docs skip, which stops the rest of the checks from reading a docs file's lines.
  const hits = removalHits(files, diff, (path) => TEST_FILE.test(path) && !DOC_FILE.test(path))
  const sections = sectionsOf(diff)
  for (const [i, whole] of files.entries()) {
    if (DOC_FILE.test(whole.path)) continue
    // Fixture data is analyzer input a rule's tests read, not this repository's runner settings.
    if (isFixturePath(whole.path)) continue
    if (!SCOPE.some((pattern) => pattern.test(whole.path))) continue
    const long = whole.lines.filter((line) => line.text.length > MAX_LINE)
    hits.push(...long.map((line) => longLineHit('tradeoff', whole, line)))
    if (!isReadByLine(whole.path)) {
      // A file with a line too long to scan already goes to a person.
      if (long.length === 0) hits.push(...settingsFileHits(whole, sections[i]!))
      continue
    }
    const file = { ...whole, lines: whole.lines.filter((line) => line.text.length <= MAX_LINE) }
    hits.push(...runHits(file, EXCLUDABLE(file.path)))
    hits.push(...retryHits(file))
    hits.push(...timeoutHits(file, TEST_FILE.test(file.path)))
  }
  return hits
}
