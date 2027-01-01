import type { SgNode } from '@ast-grep/napi'
import { keyOn, lineKey, setsOn, stringsIn, TITLED } from './code-lines.js'
import {
  all,
  argumentsOf,
  calleeOf,
  calleeRow,
  callsIn,
  isAfterUnread,
  isLoose,
  isUnreadLine,
  numberIn,
  settingsIn,
} from './code-settings.js'
import type { Entry } from './compare.js'
import { CUT, perTree, treeOf, type Tree } from './syntax.js'
import { numberOf, textKey, textSettings } from './text-settings.js'
import type { DiffLine } from './types.js'

export const NAME = /timeout(?!\w*(?:error|exception))/i
/** A timeout flag of a command in a string: `--timeout 5000`, `--hookTimeout=1000`. */
export const FLAG =
  /(--[\w-]*timeout(?!\w*(?:error|exception))[\w-]*)(\s*[:=]\s*|\s+(?=\S))([^\s,;})\]]*)/gi

/** A timeout's name and what follows it: `timeout-minutes: 5`, `timeout=5`, `SetTimeout(5)`. */
export const KEYED =
  /((?<![\w-])(?!--)[\w-]*timeout(?!\w*(?:error|exception))[\w-]*)(['"]?\s*[:=(]\s*|\s+(?=\d))([^,;})\]]*)/gi
/** A variable set for a command: `PLAYWRIGHT_TIMEOUT=5000 npx playwright test`. */
const VARIABLE = /(?<=^|[\s'"`])(\w*timeout\w*)(=)(\d[\d_.]*)(?=$|[\s'"`])/gi

const HOOK = /^(?:test\.)?(?:before|after)(?:Each|All)?(?:\.\w+)*$/
/** `setTimeout` and `clearTimeout` are timers unless a test runner owns them. */
const TIMER = /(?:^|\.)(?:set|clear)Timeout$/
const RUNNER = /^(?:jest|vi|vitest|test|testInfo|test\.info\(\))\.[^.]+$/
/** A call that sets a timeout: `setDefaultNavigationTimeout(x)`, mocha's `this.timeout(x)`. */
export const SETTER = /^(?:set[\w-]*timeout|timeout)$/i
/** `test.slow()` triples the timeout of a test; so do `it.slow(...)` and `testInfo.slow()`. */
const SLOW = /^(?:(?:test|it|describe)(?:\.\w+)*|testInfo|test\.info\(\))\.slow$/

const FRAMEWORK =
  /^(?:x|f)?(?:it|test|describe|suite|context|specify|bench|vi|vitest|jest|testInfo)\b/
const HOOK_PART = /(?:^|\.)(?:before|after)(?:Each|All)?(?:\.|$)/
const CONFIG =
  /(?:^|\.)(?:defineConfig|configure\w*|use|extend|setConfig|set[\w-]*timeout|timeout)$/i

const NOT_A_TIMEOUT = /^(?:arrow_function|function_expression|object|string|template_string)$/
/** An argument that is not itself a timeout, though a number may be in it. */
const NO_LIMIT = /^(?:arrow_function|function_expression|string|template_string)$/
const CALLBACK = /^(?:arrow_function|function_expression)$/

/** A call with a plain name that no test runner or configuration owns: its `timeout` may be test data. */
const isOrdinary = (callee: string): boolean =>
  /^[\w$]+(?:\.[\w$]+)*$/.test(callee) &&
  ![FRAMEWORK, HOOK_PART, CONFIG].some((pattern) => pattern.test(callee))

interface Found {
  name: string
  node: SgNode
  value: number | null
  /** The line of its name or call, when that is in the hunk. */
  owner?: number
  ask?: boolean
  cut?: boolean
}

/** A timeout of 0 disables the timeout: it is the largest one. */
const limit = (value: number | null): number | null => (value === 0 ? Infinity : value)

/** The timeout passed as the last argument of a test call, a hook, or a call that opened above the hunk. */
function positional(callee: string, args: readonly SgNode[]): Found | undefined {
  const last = args.at(-1)
  if (!last || NOT_A_TIMEOUT.test(String(last.kind()))) return undefined
  const found = { name: 'argument', node: last, value: limit(numberIn(last)) }
  if (callee === CUT) {
    const afterCallback = args.length > 1 && CALLBACK.test(String(args.at(-2)!.kind()))
    return afterCallback || found.value !== null ? { ...found, cut: true } : undefined
  }
  if (HOOK.test(callee)) return args.length > 1 ? found : undefined
  // In `it('x', { timeout: 5 }, fn)` the last argument is the callback.
  const callbackLast = args.length === 3 && args[1]!.kind() === 'object'
  return TITLED.test(callee) && args.length > 2 && !callbackLast ? found : undefined
}

/** The timeout a call sets by its name. */
function byName(callee: string, args: readonly SgNode[]): Found | undefined {
  const name = callee.replace(/^.*\./s, '')
  if (!NAME.test(name) || (TIMER.test(callee) && !RUNNER.test(callee))) return undefined
  if (SETTER.test(name)) {
    return args[0] && { name, node: args[0], value: limit(numberIn(args[0])) }
  }
  // `withTimeout(fn, 60_000)` sets one only when an argument is a number; the last one wins.
  const node = args.findLast((arg) => numberIn(arg) !== null)
  if (node) return { name, node, value: limit(numberIn(node)) }
  // Whether the number in `seconds(60)` is the timeout is for the classifier to read.
  const around = args.findLast(
    (arg) => !NO_LIMIT.test(String(arg.kind())) && all(arg, 'number').length > 0,
  )
  return around && { name, node: around, value: null, cut: true }
}

function fromCalls(tree: Tree, testFile: boolean): Found[] {
  return callsIn(tree).flatMap((call) => {
    const callee = calleeOf(call)
    const args = argumentsOf(call)
    const slow = testFile && SLOW.test(callee) ? [{ name: 'slow', node: call, value: null }] : []
    const last = testFile ? positional(callee, args) : undefined
    return [last, byName(callee, args), ...slow]
      .filter((found) => found !== undefined)
      .map((found) => (callee === CUT ? found : { ...found, owner: calleeRow(call) }))
  })
}

function foundIn(tree: Tree, testFile: boolean): Found[] {
  const named = settingsIn(tree, NAME).map(({ name, value, owner, optionOf }) => ({
    name,
    owner,
    node: value,
    value: limit(numberIn(value)),
    ask: testFile && optionOf !== undefined && isOrdinary(optionOf),
    cut: testFile && optionOf === CUT,
  }))
  return [...named, ...fromCalls(tree, testFile)].map((found) =>
    isLoose(found.node) ? { ...found, cut: true } : found,
  )
}

const inTests = perTree((tree) => foundIn(tree, true))
const inSource = perTree((tree) => foundIn(tree, false))

/** What an unread line must hold to be asked about: a timeout's name, or an argument after a callback. */
const MAYBE = /timeout|^\s*\}\s*,.*\)/i
/** A number after a callback. Below unread text, its call may not be the one the parser paired it with. */
const CLOSING = /^\s*\}\s*,\s*[\d_]+\s*,?\s*\)/

/** What a string sets outside a flag. It may be a command or test data, so a raise of it is asked about. */
export function stringTimeouts(text: string, line: DiffLine, whole: string): Entry[] {
  const found = [
    ...textSettings(text, VARIABLE).map((setting) => ({ ...setting, pattern: VARIABLE })),
    ...textSettings(text.replace(VARIABLE, ''), KEYED)
      .filter(({ expr }) => /[\d$]/.test(expr))
      .map((setting) => ({ ...setting, pattern: KEYED })),
  ]
  return found.map(({ name, expr, pattern }) => ({
    key: `${name.toLowerCase()} ${textKey(whole, pattern)}`,
    value: limit(numberOf(expr)),
    line,
    cut: true,
  }))
}

/** The timeouts a line of source code sets. */
export function codeTimeouts(path: string, line: DiffLine, testFile: boolean): Entry[] {
  const tree = treeOf(path, line.side)
  const here = (testFile ? inTests : inSource)(tree).filter(({ node, owner }) =>
    setsOn(line, node, owner),
  )
  const key = lineKey(
    tree,
    line,
    here.filter(({ name }) => name !== 'slow').map(({ node }) => node),
  )
  const entries: Entry[] = here.map(({ name, node, value, ask, cut }) => ({
    key: name === 'slow' ? 'slow' : `${name.toLowerCase()} ${keyOn(line, node, key)}`,
    value,
    line,
    ...(ask && { ask }),
    ...(cut && { cut }),
  }))
  const whole = lineKey(tree, line, [])
  for (const text of stringsIn(tree, line.at)) {
    for (const { name, expr } of textSettings(text, FLAG)) {
      entries.push({
        key: `${name} ${textKey(whole, FLAG)}`,
        value: limit(numberOf(expr)),
        line,
      })
    }
    entries.push(...stringTimeouts(text, line, whole))
  }
  const unclear =
    (isUnreadLine(tree, line.at) && MAYBE.test(line.text)) ||
    (testFile && isAfterUnread(tree, line.at) && CLOSING.test(line.text))
  if (entries.length === 0 && unclear) {
    entries.push({ key: 'unread', value: null, line, cut: true })
  }
  return entries
}
