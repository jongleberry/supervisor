import { grammarOf } from './grammars.js'
import { isPinnedActionBump } from './human-rules.js'
import { isProtectedPath } from '../policy/protected.js'
import { removalEvidence } from './removal-evidence.js'
import { isCode } from './syntax.js'
import { classifierPatch, type DiffFile, type Hit } from './types.js'

export const SETTINGS_RULE = 'may change how tests run'

/** Whether a grammar reads the settings of a file line by line, so that no question covers all of it. */
export const isReadByLine = (path: string): boolean => isCode(path) || grammarOf(path) !== undefined

/** Whether masking left every changed line as it was written. */
function isWhole(section: string, shown: string): boolean {
  const after = shown.split('\n')
  return section.split('\n').every((line, i) => !/^[+-]/.test(line) || line === after[i])
}

/**
 * The question about a file no grammar reads, such as YAML or a shell script: whether its change retries,
 * skips, excludes or serialises tests, or waits longer. The classifier is shown the file's whole diff. A
 * diff it cannot be shown whole escalates, as does a file that decides what merges. A file that gained no
 * line, or only moves pinned actions to other commits, has nothing to ask about.
 */
export function settingsFileHits(file: DiffFile, section: string): Hit[] {
  if (!file.lines.some(({ kind }) => kind === 'add') || isPinnedActionBump(file)) return []
  const shown = removalEvidence(section)
  const found = { check: 'tradeoff', rule: SETTINGS_RULE, file: file.path } as const
  if (shown === undefined || !isWhole(section, shown) || isProtectedPath(file.path)) {
    return [{ ...found, answer: 'escalate' }]
  }
  return [{ ...found, answer: 'uncertain', context: [], [classifierPatch]: shown }]
}
