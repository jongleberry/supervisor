/** A test-framework call: `it(`, `test.each(`, `describe.only(`, `bench(`, and the `test.use` / `test.describe.configure` forms. */
const FRAMEWORK = /^(?:x|f)?(?:it|test|describe|suite|context|specify|bench)(?:\.|$)/
/** A runner's own object (`vi.setConfig`, `jest.setTimeout`, `testInfo.setTimeout`). */
const RUNNER = /^(?:vi|vitest|jest|testInfo)(?:\.|$)/
/** A hook, in any position of the callee: `beforeEach(`, `test.afterAll(`, mocha's `before(`. */
const HOOK = /^(?:before|after)(?:Each|All)?$/
/** A config or runner-alias call by its last segment: `defineConfig`, `configure*`, `use`, `extend`, `setConfig`. */
const CONFIG = /^(?:defineConfig|configure\w*|use|extend|setConfig)$/
const SETTER = /^(?:set[\w-]*timeout|timeout)$/i
const KEYWORD = /^(?:if|for|while|switch|catch|function|return|await|typeof|void|in|of|new)$/
/** The member expression just before a `(`, with optional chaining and spacing around the dots. */
const CALLEE = /([\w$]+(?:\s*(?:\?\.|\.)\s*[\w$]+)*)$/

/** Lines kept before the key's own line when looking for the call that opened its object. */
export const WINDOW = 40

/** The callee ending `before`, normalised (`vi ?. setConfig` is `vi.setConfig`), or '' when it is incomplete. */
function calleeOf(before: string): string {
  const found = CALLEE.exec(before)
  if (!found) return ''
  // `foo().bar(` and `list[0].bar(` start mid-expression: their receiver is unknown.
  if (/(?:\.|\)|\])\s*$/.test(before.slice(0, found.index))) return ''
  return found[1]!.replace(/\s+/g, '').replaceAll('?.', '.')
}

function ordinary(callee: string): boolean {
  const parts = callee.split('.')
  const last = parts.at(-1)!
  return (
    callee !== '' &&
    !KEYWORD.test(callee) &&
    !FRAMEWORK.test(callee) &&
    !RUNNER.test(callee) &&
    !parts.some((part) => HOOK.test(part)) &&
    !CONFIG.test(last) &&
    !SETTER.test(last)
  )
}

/**
 * Whether the key that follows `before` (the code of up to `WINDOW` earlier lines on its side of the diff, then
 * its own line up to the key) sits directly inside an object literal that is an argument of an ordinary call:
 * `createDispatchIo({ owner, timeout: '30m' })`, on one line or several. The key MAY then be a fixture option
 * rather than a runner's timeout, and the classifier decides; `waitFor(fn, { timeout })` matches too. A call
 * that cannot be named (`test.each(rows)(`, `vi?.setConfig(`'s receiver), a test-framework, runner, hook,
 * config or setter call, an object with no call in range, and any text that does not parse cleanly are not ordinary.
 */
export function inFixtureCall(before: string): boolean {
  const stack: { open: string; callee: string; argument: boolean }[] = []
  let quote = ''
  let quoteAt = -1
  for (let i = 0; i < before.length; i++) {
    const char = before[i]!
    if (quote) {
      if (char === '\\') i++
      else if (char === quote) quote = ''
      else if (char === '\n' && quote !== '`') return false
    } else if (char === "'" || char === '"' || char === '`') [quote, quoteAt] = [char, i]
    else if (char === '(' || char === '{' || char === '[') {
      const head = before.slice(0, i).trimEnd()
      const callee = char === '(' ? calleeOf(head) : ''
      stack.push({ open: char, callee, argument: /[(,]$/.test(head) })
    } else if (char === ')' || char === '}' || char === ']') stack.pop()
  }
  // A quoted key (`'timeout': x`) begins with the quote that was open when the key's name started.
  const [call, object] = [stack.at(-2), stack.at(-1)]
  return (
    (!quote || quoteAt === before.length - 1) &&
    object?.open === '{' &&
    object.argument &&
    call?.open === '(' &&
    ordinary(call.callee)
  )
}
