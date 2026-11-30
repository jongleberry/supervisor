export type CheckName = 'always-human' | 'tradeoff'

export const CHECKS: readonly CheckName[] = ['always-human', 'tradeoff']

/** One added or removed line. `line` is the new file's line for an add, the old file's for a remove. */
export interface DiffLine {
  kind: 'add' | 'remove'
  line: number
  text: string
  /** Lines of one uninterrupted run of changes share a block; context or a new hunk starts another. */
  block: number
  /** The hunk's lines on this line's side (context and its own kind), and this line's index in them. */
  side: readonly string[]
  at: number
}

export interface DiffFile {
  path: string
  oldPath: string
  status: 'modified' | 'added' | 'deleted' | 'renamed'
  lines: DiffLine[]
}

/** One reason a diff must go to a person. A path hit has no line. */
export interface Hit {
  check: CheckName
  rule: string
  file: string
  line?: number
  text?: string
}
