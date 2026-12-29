import { createHash } from 'node:crypto'
import type { Hit } from './types.js'

/** A classifier answer for one uncertain diff hit is keyed `<HIT_PREFIX><hash of the hit>`. */
export const HIT_PREFIX = 'supervisor/timeout-hit#'

export const REMOVAL_PREFIX = 'supervisor/removed-test-hit#'

/** The uncertain hits among `hits`. */
export const uncertainOf = (hits: readonly Hit[]): Hit[] =>
  hits.filter((hit) => hit.answer === 'uncertain')

/** A short hash of the hit's file, line and text: it binds an answer to that one hit. */
export function hitHash(hit: Hit): string {
  const parts = [hit.file, String(hit.line ?? ''), hit.text ?? '']
  if (hit.rule === 'removes a test') parts.push(hitInputText(hit))
  return createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 12)
}

export const hitKey = (hit: Hit): string =>
  `${hit.rule === 'removes a test' ? REMOVAL_PREFIX : HIT_PREFIX}${hitHash(hit)}`

/** The data the hit classifier reads: the hit's file and line and its evidence. */
export function hitInputText(hit: Hit): string {
  return [
    `file: ${hit.file}`,
    `line: ${hit.line ?? (hit.rule === 'removes a test' ? 'all' : '')}`,
    ...(hit.context ?? []),
  ].join('\n')
}
