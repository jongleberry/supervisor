import { changeHits, isComment, type Entry } from './compare.js'
import { isProtectedPath } from '../policy/protected.js'
import { inFixtureCall, WINDOW } from './fixture-timeout.js'
import { closesTestCall } from './opener.js'
import { stripComment } from './strip-comment.js'
import { bareTimeout, namedTimeouts, positional } from './timeout-value.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/**
 * The runner's own timeout setters (`jest.`, `vi.`, `vitest.`, Playwright's `test.` and `testInfo.`);
 * a bare `setTimeout` is a timer, not a test timeout.
 */
const TIMER = /(?<!\b(?:jest|vi|vitest|test|testInfo|test\.info\(\))\.)\b(?:set|clear)Timeout\b/g
const STRING = `(?:'[^']*'|"[^"]*")`
/**
 * An import, a re-export from a module or a destructured `require` without defaults that is the whole line: it
 * names a binding, it sets nothing. Anything after the statement's `;` is read, so such a line is scanned whole.
 */
const IMPORT = new RegExp(
  '^\\s*(?:' +
    [
      `import\\b(?:[^;]*\\bfrom\\s*${STRING}|\\s*\\{[^;]*$|\\s*\\*[^;]*$)`,
      `export\\s*(?:type\\s*)?(?:\\*|\\{[^}]*\\})\\s*(?:as\\s+\\w+\\s*)?from\\s*${STRING}`,
      '(?:const|let|var)\\s*\\{[^}=]*\\}\\s*=\\s*require\\([^()]*\\)',
    ].join('|') +
    ')\\s*;?\\s*$',
)
/** `test.slow()` triples the timeout of a test; so do `it.slow(...)` and `test.describe.slow(...)`. */
const SLOW = /(?<![\w$])(?:(?:test|it|describe)(?:\.\w+)*|testInfo|test\.info\(\))\.slow\s*\(/
/**
 * The title of a test-framework call: `it('timeout 5', fn)`, `describe.only("x")`, `test.each(rows)('x')`.
 * A string passed to any other call, such as a command run by `execSync`, is read.
 */
const TITLE =
  /((?<![\w$])(?:x|f)?(?:it|test|describe|suite|context|specify|bench)(?:\.\w+)*(?:\([^()]*\)|`[^`]*`)?)\s*\(\s*(['"`])(?:\\.|(?!\2).)*\2/g

/** A line without its test titles, trailing comment and timers: what is left can set a timeout. */
export function code(text: string): string {
  return stripComment(
    text.replace(TITLE, (_, head: string, quote: string) => `${head}(${quote}${quote}`),
  ).replace(TIMER, '')
}

export { isComment }

/** Whether a line is the last of its call's arguments: the next line on its side closes the call. */
function endsArguments(line: DiffLine): boolean {
  const next = line.side[line.at + 1]
  return next === undefined || /^\s*\)/.test(next)
}

/** The code before `at` on the line and on up to `WINDOW` earlier lines of its side, comments dropped. */
function beforeKey(line: DiffLine, text: string, at: number): string {
  const earlier = line.side.slice(Math.max(0, line.at - WINDOW), line.at)
  return [...earlier.filter((each) => !isComment(each)).map(code), text.slice(0, at)].join('\n')
}

/** The timeouts a line sets: a test call's last argument, else its named settings. */
function entriesOf(line: DiffLine, testFile: boolean): Entry[] {
  if (isComment(line.text)) return []
  const text = code(line.text)
  if (IMPORT.test(text)) return []
  // The titles stay in the pairing key: `it('fast', fn, 1000)` is not `it('slow', fn, 1000)`.
  const titles = [...line.text.matchAll(TITLE)].map(([title]) => title).join(' ')
  const keyed = (key: string, value: number | null): Entry[] => [
    { key: `${titles}${key}`, value, line },
  ]
  const last = testFile ? positional(text) : undefined
  if (last && (!last.closing || closesTestCall(line))) return keyed(last.key, last.value)
  const alone = testFile ? bareTimeout(text) : undefined
  if (alone !== undefined && endsArguments(line) && closesTestCall(line)) {
    return keyed('timeout argument #', alone)
  }
  const slow = testFile && SLOW.test(text) ? keyed('slow#', null) : []
  const named = namedTimeouts(text).flatMap(({ key, value, at }) => {
    const ask = testFile && at !== undefined && inFixtureCall(beforeKey(line, text, at))
    return keyed(key, value).map((entry) => (ask ? { ...entry, ask } : entry))
  })
  return [...named, ...slow]
}

/**
 * Fails safe: every changed timeout is a hit unless a removed timeout of the same kind proves it stayed
 * the same or went down. An unreadable value, a new timeout and an unpaired one are all hits. A new
 * timeout with nothing removed to compare is `uncertain` when its value is readable or it is marked `ask`
 * (a test file's option of an ordinary call, whatever its value); every other hit escalates.
 */
export function timeoutHits(file: DiffFile, testFile: boolean): Hit[] {
  // A policy file is never asked about: a classifier cannot clear a change to what decides a merge.
  const ask = !isProtectedPath(file.path)
  return changeHits(file, 'raises a timeout', (line) => entriesOf(line, testFile), 'was: none', ask)
}
