import { createHash } from 'node:crypto'
import { removalPatch, type Hit } from './types.js'

/** Each built-in has a separate namespace for its hit hashes. */
export const HIT_PREFIX = 'supervisor/timeout-hit#'

export const REMOVAL_PREFIX = 'supervisor/removed-test-hit#'

/** The uncertain hits among `hits`. */
export const uncertainOf = (hits: readonly Hit[]): Hit[] =>
  hits.filter((hit) => hit.answer === 'uncertain')

/** Bind the answer to the hit and, for removals, the masked evidence. */
export function hitHash(hit: Hit): string {
  const parts = [hit.file, String(hit.line ?? ''), hit.text ?? '']
  if (hit[removalPatch] !== undefined) parts.push(hitInputText(hit))
  return createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 12)
}

export const hitKey = (hit: Hit): string =>
  `${hit.rule === 'removes a test' ? REMOVAL_PREFIX : HIT_PREFIX}${hitHash(hit)}`

/** The data the hit classifier reads: the hit's file and line and its evidence. */
export function hitInputText(hit: Hit): string {
  if (hit[removalPatch] !== undefined) return [...hit.context!, hit[removalPatch]].join('\n')
  return [`file: ${hit.file}`, `line: ${hit.line ?? ''}`, ...(hit.context ?? [])].join('\n')
}
