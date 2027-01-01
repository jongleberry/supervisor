import type { SgNode } from '@ast-grep/napi'
import { setsOn, stringsIn } from './code-lines.js'
import {
  all,
  calleeOf,
  callsIn,
  endRow,
  isUnreadLine,
  nameOf,
  numberIn,
  rowOf,
  settingsIn,
  type Setting,
} from './code-settings.js'
import { asked, hit } from './compare.js'
import { isProtectedPath } from '../policy/protected.js'
import { isCode, perTree, treeOf, type Tree } from './syntax.js'
import {
  runsOn,
  SERIAL as SERIAL_TOKENS,
  SKIP as SKIP_TOKENS,
  type TokenRule,
} from './token-runs.js'
import { settingsNamed } from './token-settings.js'
import type { DiffFile, DiffLine, Hit } from './types.js'

/** A way to run fewer tests, or to run them one at a time. */
interface Rule {
  rule: string
  /** What sets it in files ast-grep does not read, and on lines it could not. */
  text: RegExp
  /** The flags and `name=value` settings of a command: all that is matched in the strings of source code. */
  flags?: RegExp
  /** What sets it in Python, Go, Rust and Java. */
  tokens: TokenRule
  /** The settings in source code that set it. */
  settings: (tree: Tree) => Setting[]
  /** The lines of source code that name something that sets it, such as `it.skip`. */
  rows: (tree: Tree) => ReadonlySet<number>
}

/** Nodes that wrap a value, or start with one: `(1 as number)`, `true && ci`, `'slow: '.concat(why)`. */
const LED = /^(?:as|satisfies|parenthesized|non_null|binary|member|call)_expression$/

/** The value an expression starts with: `skip: true && ci` can skip as `skip: true` does. */
function plain(node: SgNode): SgNode {
  return LED.test(String(node.kind()))
    ? plain(node.children().find((child) => child.isNamed())!)
    : node
}

const either = (...patterns: RegExp[]) => new RegExp(patterns.map(({ source }) => source).join('|'))

const SKIP_NAME = /^(?:.*\.)?(?:it|test|describe|suite|context)\.(?:skip|skipIf|todo|fixme|fails)$/
const X_TEST = /^(?:xit|xtest|xdescribe|xcontext)\b/
const SERIAL = /^serial$/

const SERIAL_FLAGS =
  /--runInBand\b|--no-file-parallelism\b|--(max-?workers|workers|test-threads|max-?concurrency|jobs)[= ]1\b/
const SERIAL_COMMAND = either(
  SERIAL_FLAGS,
  /\b(maxWorkers|workers|maxConcurrency|max_workers|numWorkers)=['"]?1\b|\b(fileParallelism|fullyParallel)=false\b/,
)
const WORKERS = /^(?:maxWorkers|workers|maxConcurrency|max_workers|numWorkers)$/
const PARALLEL = /^(?:fileParallelism|fullyParallel)$/

const EXCLUDE_FLAGS =
  /--(testPathIgnorePatterns|testIgnore|exclude|deselect|grep-invert)\b|--ignore(-glob)?[=\s]|(^|\s)-k\s*=?\s*['"\\]*\s*not\b/
const EXCLUDE_NAMES =
  'exclude|testIgnore|testPathIgnorePatterns|modulePathIgnorePatterns|collect_ignore(?:_glob)?|norecursedirs'

const SKIP: Rule = {
  rule: 'adds a skip',
  text: /\b(it|test|describe|suite|context)\.(skip|skipIf|todo|fixme|fails)\b|\b(xit|xtest|xdescribe|xcontext)\s*\(|@pytest\.mark\.(skip|skipif|xfail)\b|\bpytest\.(skip|xfail)\s*\(|\bt\.Skip(f|Now)?\s*\(|@(Ignore|Disabled)\b|\[Fact\(.*\bSkip\s*=|#\[ignore\b|\bskip['"]?\s*:\s*(true|['"`])/,
  tokens: SKIP_TOKENS,
  settings: perTree((tree) =>
    settingsIn(tree, /^skip$/).filter(({ value }) =>
      /^(?:true|string|template_string)$/.test(String(plain(value).kind())),
    ),
  ),
  rows: perTree(
    (tree) =>
      new Set([
        ...all(tree.root, 'member_expression')
          .filter((node) => SKIP_NAME.test(nameOf(node)))
          .map(endRow),
        ...callsIn(tree)
          .filter((call) => X_TEST.test(calleeOf(call)))
          .map(rowOf),
      ]),
  ),
}

const SERIALISE: Rule = {
  rule: 'serialises a suite',
  text: either(
    SERIAL_FLAGS,
    /\b(maxWorkers|workers|maxConcurrency|max_workers|numWorkers)['"]?\s*[:=]\s*['"]?1\b|\b(fileParallelism|fullyParallel)['"]?\s*[:=]\s*false\b|\bsingleThread['"]?\s*:\s*true\b|\bmode['"]?\s*:\s*['"]serial['"]|\bdescribe\.serial\b|\.serial\s*\(/,
  ),
  flags: SERIAL_COMMAND,
  tokens: { switches: SERIAL_TOKENS, flags: SERIAL_COMMAND },
  settings: perTree((tree) => [
    ...settingsIn(tree, WORKERS).filter(
      ({ value }) => (numberIn(value) ?? numberIn(plain(value))) === 1,
    ),
    ...settingsIn(tree, PARALLEL).filter(({ value }) => plain(value).kind() === 'false'),
    ...settingsIn(tree, /^singleThread$/).filter(({ value }) => plain(value).kind() === 'true'),
    ...settingsIn(tree, /^mode$/).filter(({ value }) =>
      SERIAL.test(plain(value).text().slice(1, -1)),
    ),
  ]),
  rows: perTree(
    (tree) =>
      new Set(
        all(tree.root, 'member_expression')
          .filter((node) => SERIAL.test(node.field('property')!.text()))
          .filter(
            (node) =>
              /(?:^|\.)describe\.serial$/.test(nameOf(node)) ||
              node.parent()!.kind() === 'call_expression',
          )
          .map(endRow),
      ),
  ),
}

const EXCLUDE_COMMAND = either(EXCLUDE_FLAGS, new RegExp(`\\b(?:${EXCLUDE_NAMES})=`))
const EXCLUDE_NAME = new RegExp(`^(?:${EXCLUDE_NAMES})$`)

/** Leaves tests out of a run: a setting or a flag, or a deselect, in test-runner configuration and scripts. */
const EXCLUDE: Rule = {
  rule: 'excludes tests',
  text: either(new RegExp(`\\b(?:${EXCLUDE_NAMES})['"]?\\s*[:=]`), EXCLUDE_FLAGS),
  flags: EXCLUDE_COMMAND,
  tokens: { switches: [[settingsNamed(EXCLUDE_NAME), () => true]], flags: EXCLUDE_COMMAND },
  settings: perTree((tree) => settingsIn(tree, EXCLUDE_NAME)),
  rows: () => new Set(),
}

/** The tree that reads the line, or undefined when only its text can be matched. */
function treeFor(path: string, line: DiffLine): Tree | undefined {
  const tree = isCode(path) ? treeOf(path, line.side) : undefined
  return tree && isUnreadLine(tree, line.at) ? undefined : tree
}

function sets(
  { text, flags, tokens, settings, rows }: Rule,
  path: string,
  line: DiffLine,
): boolean {
  const tree = treeFor(path, line)
  if (!tree) return runsOn(tokens, path, line) ?? text.test(line.text)
  return (
    rows(tree).has(line.at) ||
    settings(tree).some(({ value, owner }) => setsOn(line, value, owner)) ||
    (flags !== undefined && stringsIn(tree, line.at).some((string) => flags.test(string)))
  )
}

/**
 * Every added skip and serialised suite and, where a file can set one, every added exclusion. On a
 * line that is not read as JavaScript or TypeScript, it may be a comment or data: the classifier is asked.
 */
export function runHits(file: DiffFile, excludable: boolean): Hit[] {
  const rules = excludable ? [SKIP, SERIALISE, EXCLUDE] : [SKIP, SERIALISE]
  // A policy file is never asked about: a classifier cannot clear a change to what decides a merge.
  const ask = !isProtectedPath(file.path)
  return file.lines
    .filter((line) => line.kind === 'add')
    .flatMap((line) => {
      const report = ask && !treeFor(file.path, line) ? asked : hit
      return rules
        .filter((rule) => sets(rule, file.path, line))
        .map(({ rule }) => report(rule, file, line))
    })
}
