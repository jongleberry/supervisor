import { createHash } from 'node:crypto'
import { evidenceOf } from './evidence.js'
import { DOC_FILE } from './human-rules.js'
import { isFixturePath, isSnapshotPath } from './inert-paths.js'
import { isDependencyVersionBump, isLockfile } from './manifest.js'
import { QUESTIONS, type Scope } from './questions.js'
import { isScript } from './grammars.js'
import { classifierPatch, type DiffFile, type Hit } from './types.js'

const TEST_FILE =
  /(^|\/)(tests?|__tests__|specs?|e2e|integration|cypress|playwright)\/|\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.(go|py)$|(^|\/)conftest\.py$/

/** Runner configuration and package scripts. A CI file is not here: it always goes to a person. */
const RUN_FILE =
  /(^|\/)(vitest|jest|playwright|cypress|karma|wdio|mocha)[\w.-]*\.config\.\w+$|(^|\/)\.mocharc[\w.]*$|(^|\/)(pytest|tox)\.ini$|(^|\/)(package\.json|pyproject\.toml|setup\.cfg)$/

const isInert = (path: string): boolean => DOC_FILE.test(path) || isFixturePath(path)

const isTest = (path: string): boolean => TEST_FILE.test(path) && !isInert(path)

const isRun = (path: string): boolean => RUN_FILE.test(path) && !isInert(path)

/** A test file that selects tests: shared setup or a script, not the source of a test. */
const isSelection = (path: string): boolean =>
  isRun(path) || (isTest(path) && (/(^|\/)conftest\.py$/.test(path) || isScript(path)))

const isChanged = (file: DiffFile): boolean =>
  file.status !== 'deleted' && file.lines.length > 0 && !isDependencyVersionBump(file)

const losesTest = (file: DiffFile): boolean =>
  isTest(file.oldPath) &&
  (file.status === 'deleted' ||
    file.path !== file.oldPath ||
    file.lines.some(({ kind }) => kind === 'remove'))

/** A new snapshot replaces no expected output, so it raises nothing. */
const changesSnapshot = (file: DiffFile): boolean =>
  file.status !== 'added' && isSnapshotPath(file.oldPath)

const isNotLockfile = (file: DiffFile): boolean => !isLockfile(file.path)

/** The files that raise a question, and the files it is shown. */
const SCOPES: Record<
  Scope,
  { asks: (file: DiffFile) => boolean; shows?: (file: DiffFile) => boolean }
> = {
  runs: { asks: (file) => isChanged(file) && (isTest(file.path) || isRun(file.path)) },
  selection: { asks: (file) => isChanged(file) && isSelection(file.path) },
  'removed-tests': { asks: losesTest, shows: isNotLockfile },
  snapshots: { asks: changesSnapshot, shows: isNotLockfile },
}

/**
 * The questions to ask about a diff, one hit each. `sections` holds the text of each file's part. A
 * change that cannot be shown to the classifier whole goes to a person.
 */
export function questionHits(files: readonly DiffFile[], sections: readonly string[]): Hit[] {
  const hits = QUESTIONS.flatMap((question): Hit[] => {
    const { asks, shows = asks } = SCOPES[question.scope]
    const [first, ...rest] = files.filter(asks)
    if (!first) return []
    const more = rest.length > 0 ? { text: `and ${rest.length} more changed files` } : {}
    const found = { check: 'tradeoff', file: first.path } as const
    const evidence = evidenceOf(sections.filter((_, i) => shows(files[i]!)).join(''))
    if ('unshown' in evidence) {
      const rule = 'test change no classifier can read'
      return [{ ...found, rule, answer: 'escalate', text: evidence.unshown }]
    }
    return [
      {
        ...found,
        rule: question.rule,
        answer: 'uncertain',
        ...more,
        question: question.name,
        [classifierPatch]: evidence.patch,
      },
    ]
  })
  // Questions shown the same change fail for the same reason: say it once.
  const seen = new Set<string>()
  return hits.filter(({ answer, text }) => {
    if (answer === 'uncertain') return true
    const isNew = !seen.has(text!)
    seen.add(text!)
    return isNew
  })
}

/** The uncertain hits among `hits`. */
export const uncertainOf = (hits: readonly Hit[]): Hit[] =>
  hits.filter((hit) => hit.answer === 'uncertain')

/** Where a question's answer goes. It is bound to what the classifier was shown. */
export function hitKey(hit: Hit): string {
  const shown = createHash('sha256').update(hit[classifierPatch]!).digest('hex').slice(0, 12)
  return `supervisor/${hit.question}#${shown}`
}
