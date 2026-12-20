/** A test-framework call: `it(`, `test.each(`, `describe.only(`, `bench(`, and the `test.use` / `test.describe.configure` forms. */
const FRAMEWORK = /^(?:x|f)?(?:it|test|describe|suite|context|specify|bench)(?:\.|$)/
/** A runner's own object (`vi.setConfig`, `jest.setTimeout`, `testInfo.setTimeout`) or config call. */
const RUNNER = /^(?:vi|vitest|jest|testInfo)(?:\.|$)/
const CONFIG = /^(?:defineConfig|configure\w*)$/
const SETTER = /^(?:set[\w-]*timeout|timeout)$/i

function ordinary(callee: string): boolean {
  const last = callee.split('.').at(-1)!
  return !FRAMEWORK.test(callee) && !RUNNER.test(callee) && !CONFIG.test(last) && !SETTER.test(last)
}

/**
 * Whether the text at `at` sits directly inside an object literal that is an argument of an ordinary call
 * opened on the same line: `createDispatchIo({ owner, timeout: '30m' })`. It is a fixture's option, not a
 * runner's timeout. A call that cannot be named (`test.each(rows)(`), a test-framework or runner call, a
 * setter and a config call are not ordinary, and neither is an object with no call on the line.
 */
export function inFixtureCall(text: string, at: number): boolean {
  const stack: { open: string; callee: string; argument: boolean }[] = []
  let quote = ''
  for (let i = 0; i < at; i++) {
    const char = text[i]!
    if (quote) {
      if (char === '\\') i++
      else if (char === quote) quote = ''
    } else if (char === "'" || char === '"' || char === '`') quote = char
    else if (char === '(' || char === '{' || char === '[') {
      const before = text.slice(0, i).trimEnd()
      const callee = char === '(' ? (/([\w$.]+)$/.exec(before)?.[1] ?? '') : ''
      stack.push({ open: char, callee, argument: /[(,]$/.test(before) })
    } else if (char === ')' || char === '}' || char === ']') stack.pop()
  }
  const [call, object] = [stack.at(-2), stack.at(-1)]
  return (
    (!quote || text[at - 1] === quote) &&
    object?.open === '{' &&
    object.argument &&
    call?.open === '(' &&
    call.callee !== '' &&
    ordinary(call.callee)
  )
}
