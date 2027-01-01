import { normalize } from './code-lines.js'

/** A setting matched in text: its name, its value as written, and what follows its name. */
export interface TextSetting {
  name: string
  expr: string
  separator: string
  /** The text after the name and separator, to the end of the line. */
  rest: string
}

const COMMENT = /\s(?:#|\/\/).*$/
const NUMBER = /^\d[\d_]*(?:\.\d+)?$/

/** A value without the comment after it. */
export const uncommented = (expr: string): string => expr.replace(COMMENT, '').trim()

/** The number in a value of a configuration line or a command, or `null` when it is not plain. */
export function numberOf(expr: string): number | null {
  const text = uncommented(expr).replace(/^['"`]|['"`]+$/g, '')
  const factors = text.split('*').map((factor) => factor.trim())
  if (!factors.every((factor) => NUMBER.test(factor))) return null
  return factors.reduce((product, factor) => product * Number(factor.replaceAll('_', '')), 1)
}

/**
 * The settings `pattern` matches on a line of a file that is not source code ast-grep reads, such as YAML,
 * JSON or a command. The pattern's groups are the name, the separator and the value.
 */
export const textSettings = (text: string, pattern: RegExp): TextSetting[] =>
  [...text.matchAll(pattern)].map((match) => ({
    name: match[1]!,
    separator: match[2]!.trim(),
    expr: match[3]!,
    rest: text.slice(match.index + match[0].length - match[3]!.length),
  }))

/** The line as a pairing key: the value of every match blanked, and a trailing comment removed. */
export const textKey = (text: string, pattern: RegExp): string =>
  normalize(
    text
      .replace(pattern, (_, name: string, separator: string) => `${name}${separator}<>`)
      .replace(COMMENT, ''),
  )
