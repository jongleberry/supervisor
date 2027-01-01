import { createHash } from 'node:crypto'
import { SETTINGS_RULE } from './settings-file.js'
import { classifierPatch, type Hit } from './types.js'

/** Each built-in has a separate namespace for its hit hashes. */
export const HIT_PREFIX = 'supervisor/timeout-hit#'

export const REMOVAL_PREFIX = 'supervisor/removed-test-hit#'

/** Retries, skips, serialised suites and exclusions. */
export const RUN_PREFIX = 'supervisor/run-setting-hit#'

/** A whole file no grammar reads, which may set any of these or a timeout. */
export const FILE_PREFIX = 'supervisor/settings-file-hit#'

const RUN_RULES = new Set(['adds a retry', 'adds a skip', 'serialises a suite', 'excludes tests'])

/** Whether a classifier result's key belongs to one diff hit. */
export const isHitKey = (key: string): boolean =>
  [HIT_PREFIX, REMOVAL_PREFIX, RUN_PREFIX, FILE_PREFIX].some((prefix) => key.startsWith(prefix))

/** The uncertain hits among `hits`. */
export const uncertainOf = (hits: readonly Hit[]): Hit[] =>
  hits.filter((hit) => hit.answer === 'uncertain')

/** Bind the answer to the hit and, for removals and whole files, the masked patch. One line can set two run settings. */
export function hitHash(hit: Hit): string {
  const parts = [hit.file, String(hit.line ?? ''), hit.text ?? '']
  if (hit[classifierPatch] !== undefined) parts.push(hitInputText(hit))
  if (RUN_RULES.has(hit.rule)) parts.push(hit.rule)
  return createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 12)
}

function prefixOf(rule: string): string {
  if (rule === 'removes a test') return REMOVAL_PREFIX
  if (rule === SETTINGS_RULE) return FILE_PREFIX
  return RUN_RULES.has(rule) ? RUN_PREFIX : HIT_PREFIX
}

export const hitKey = (hit: Hit): string => `${prefixOf(hit.rule)}${hitHash(hit)}`

/** The data the hit classifier reads: the hit's file and line and its evidence. */
export function hitInputText(hit: Hit): string {
  if (hit[classifierPatch] !== undefined) return [...hit.context!, hit[classifierPatch]].join('\n')
  const suspected = RUN_RULES.has(hit.rule) ? [`suspected: ${hit.rule}`] : []
  return [
    `file: ${hit.file}`,
    `line: ${hit.line ?? ''}`,
    ...suspected,
    ...(hit.context ?? []),
  ].join('\n')
}
