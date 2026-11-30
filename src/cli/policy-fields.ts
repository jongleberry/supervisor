import { isObject } from '../state/json.js'

/** A usage error about one option: printed as one line, without the usage text. */
export class OptionError extends Error {}

/** The option error for an argument the command does not know, or that lacks its value. */
export function unknownOption(arg: string): OptionError {
  return new OptionError(`Unknown or incomplete option: ${arg}`)
}

function pick(value: unknown, path: string): unknown {
  let current = value
  for (const key of path.split('.')) {
    if (!isObject(current) && !Array.isArray(current)) return undefined
    current = Object.hasOwn(current, key) ? (current as Record<string, unknown>)[key] : undefined
  }
  return current
}

/** The names of a `--fields` list, trimmed; an empty name is a usage error. */
export function fieldNames(spec: string): string[] {
  const names = spec.split(',').map((name) => name.trim())
  if (names.some((name) => name === '')) throw new OptionError('--fields needs a name list: a,b.c')
  return names
}

/**
 * The JSON text of only the fields `spec` names: a comma-separated list of names, where `a.b`
 * reads `b` inside `a`. Each field is printed under the name it was given. A field the value does
 * not have is an error naming it, so a typo is not mistaken for an empty answer.
 */
export function selectFields(value: unknown, spec: string): string {
  const names = fieldNames(spec)
  const selected: Record<string, unknown> = {}
  for (const name of names) {
    const found = pick(value, name)
    if (found === undefined) throw new OptionError(`Unknown field: ${name}`)
    selected[name] = found
  }
  return `${JSON.stringify(selected, null, 2)}\n`
}

/** The JSON text of a whole value, or of only the fields `spec` names. */
export function jsonText(value: unknown, spec: string | undefined): string {
  return spec === undefined ? `${JSON.stringify(value, null, 2)}\n` : selectFields(value, spec)
}
