/** `gh api` flags that carry a request body, and so turn a read into a write. */
const BODY_FLAG = /^(?:-[fF]|--(?:field|raw-field|input)(?:=|$))/

/** The method a flag sets, in any of its forms, or undefined when the argument sets none. */
function methodOf(args: string[], index: number): string | undefined {
  const arg = args[index]!
  if (arg === '-X' || arg === '--method') return args[index + 1] ?? ''
  if (arg.startsWith('--method=')) return arg.slice('--method='.length)
  if (arg.startsWith('-X')) return arg.slice(2)
  return undefined
}

/**
 * Whether a `gh api` call can write: a body flag in any spelling (`-f`, `-fkey=value`,
 * `--field=k=v`, `--input=file`), or a method other than GET, even on an allowed endpoint.
 */
export function canWrite(args: string[]): boolean {
  return args.some((arg, index) => {
    if (BODY_FLAG.test(arg)) return true
    const method = methodOf(args, index)
    return method !== undefined && method.toUpperCase() !== 'GET'
  })
}
