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
  /** The indexes of the changed lines in `side`. */
  changed: ReadonlySet<number>
}

export interface DiffFile {
  path: string
  oldPath: string
  status: 'modified' | 'added' | 'deleted' | 'renamed'
  lines: DiffLine[]
}

/**
 * What a hit asks for. `escalate` goes to a person whatever a classifier says. `uncertain` is a question
 * about the change, which a classifier answers.
 */
export type HitAnswer = 'escalate' | 'uncertain'

/** What a classifier is shown stays out of diff-check JSON, which serializes every hit. */
export const classifierPatch = Symbol('classifierPatch')

/** One reason a diff must go to a person. A path hit has no line. */
export interface Hit {
  check: CheckName
  rule: string
  file: string
  answer: HitAnswer
  /** The path before a rename, when it differs from `file`: a content hit belongs to both paths. */
  oldFile?: string
  line?: number
  text?: string
  /** The name of the question an `uncertain` hit asks. */
  question?: string
  [classifierPatch]?: string
}

/** One named answer a classifier gives, and the values it may take. */
export type ClassifierOutput =
  | { type: 'criteria' | 'ordinal'; values: string[] }
  | { type: 'numeric'; min: number; max: number }

export interface ClassifierDef {
  description: string
  /** The model the definition asks for; the skill passes it on as a hint. */
  model: string
  prompt: string
  outputs: Record<string, ClassifierOutput>
}
