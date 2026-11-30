import { DOC_FILE } from './human-rules.js'
import { closesTestCall } from './opener.js'
import { hitLine } from './secrets.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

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
    rule: 'adds a retry',
    pattern:
      /(?<![\w-])(retries|retry|retryTimes|maxRetries|max_retries|max[-_]attempts|reruns?|rerunFailures?)\b['"]?\s*[:=]\s*(?!\s|0\b|false\b|null\b|undefined\b)|\bretry(Times)?\s*\(\s*(?!\s|0\b)|--(retries|reruns?|retry)\b|\buses:\s*[\w.-]+\/retry@/i,
  },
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

const NUMBER = /\d[\d_]*(\.\d+)?/g
const TIMEOUT = /timeout/i
const TEST_FILE = new RegExp(`${SCOPE[0]!.source}|${SCOPE[1]!.source}`)
/** The runner's own timeout setters; a bare `setTimeout` is a timer, not a test timeout. */
const TIMER = /(?<!\b(?:jest|vi|vitest)\.)\b(?:set|clear)Timeout\b/g
/** A timeout passed as the last argument of a test call, such as `}, 2000)` or `it('x', fn, 2000)`. */
const POSITIONAL =
  /^\s*(?:\}\s*,|(?:it|test|describe|suite|beforeEach|afterEach|beforeAll|afterAll)\b.*,)\s*\d[\d_]*\s*\)\s*;?\s*(?:\/\/.*)?$/
/** A timeout added where none was removed counts only when it carries a number or sets a runner timeout. */
const NEW_TIMEOUT = /\d|\b(?:test|hook|teardown)Timeout\b|\b(?:jest|vi|vitest)\.setTimeout\b/
const KEY = /[\w-]*timeout[\w-]*/i

function numbers(text: string): number[] {
  return Array.from(text.matchAll(NUMBER), ([value]) => Number(value.replaceAll('_', '')))
}

/** Whether `after` (same text around the numbers as `before`) has its numbers raised: none lower, one higher. */
function raisesTimeout(before: string, after: string): boolean {
  const [was, now] = [numbers(before), numbers(after)]
  return now.every((value, i) => value >= was[i]!) && now.some((value, i) => value > was[i]!)
}

const skeleton = (text: string) => text.replace(NUMBER, '#')
const named = (text: string) => TIMEOUT.test(text.replace(TIMER, ''))
const keyOf = (text: string) => KEY.exec(text.replace(TIMER, ''))?.[0]?.toLowerCase()

function timeoutHits(file: DiffFile): Hit[] {
  const hits: Hit[] = []
  const positional = TEST_FILE.test(file.path)
  const timeoutLine = (line: DiffLine) =>
    named(line.text) ||
    (positional &&
      POSITIONAL.test(line.text) &&
      (!/^\s*\}/.test(line.text) || closesTestCall(line)))
  const byBlock = Map.groupBy(file.lines, (line) => line.block)
  for (const lines of byBlock.values()) {
    const removed = lines.filter((line) => line.kind === 'remove' && timeoutLine(line))
    for (const line of lines.filter((l) => l.kind === 'add' && timeoutLine(l))) {
      // Pair by the text around the numbers, so a deleted timeout line cannot shift the pairing.
      let index = removed.findIndex((old) => skeleton(old.text) === skeleton(line.text))
      if (index >= 0) {
        const [old] = removed.splice(index, 1)
        if (raisesTimeout(old!.text, line.text)) {
          hits.push(hit('raises a timeout', file, line, `was: ${hitLine(old!.text, 80)}`))
        }
        continue
      }
      if (!named(line.text)) continue
      // The line changed more than its numbers: pair by the timeout's name, else it is a new timeout.
      const key = keyOf(line.text)
      index = removed.findIndex((old) => keyOf(old.text) === key)
      if (index >= 0) {
        const [old] = removed.splice(index, 1)
        const [was, now] = [numbers(old!.text)[0], numbers(line.text)[0]]
        if (now !== undefined && (was === undefined || now > was)) {
          hits.push(hit('raises a timeout', file, line, `was: ${hitLine(old!.text, 80)}`))
        }
      } else if (NEW_TIMEOUT.test(line.text.replace(TIMER, ''))) {
        hits.push(hit('raises a timeout', file, line, 'was: none'))
      }
    }
  }
  return hits
}

function hit(rule: string, file: DiffFile, line: DiffLine, note = ''): Hit {
  const text = `+${hitLine(line.text, 120)}${note ? ` (${note})` : ''}`
  return { check: 'tradeoff', rule, file: file.path, line: line.line, text }
}

/** Every added retry, skip, serialisation and raised timeout in a test, test-runner, CI or package file. */
export function tradeoffHits(files: readonly DiffFile[]): Hit[] {
  const hits: Hit[] = []
  for (const file of files) {
    if (DOC_FILE.test(file.path) || !SCOPE.some((pattern) => pattern.test(file.path))) continue
    for (const line of file.lines.filter((entry) => entry.kind === 'add')) {
      for (const { rule, pattern } of ADD_RULES) {
        if (pattern.test(line.text)) hits.push(hit(rule, file, line))
      }
    }
    hits.push(...timeoutHits(file))
  }
  return hits
}
