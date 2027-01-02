import { CORE_PROVENANCE_FIELDS } from '../config/provenance.js'
import { hasUnclosedFence, stripCodeFences } from './body-text.js'
import { hasGhHint } from './gh-hint.js'
import { createCommentStripper } from './html-comments.js'
import {
  PROVENANCE_END_MARKER,
  PROVENANCE_MARKER,
  validateProvenanceSection,
} from './provenance.js'
import { containsCredential } from '../lib/redact.js'

export const VALIDATOR_RULE_IDS = [
  'title-required',
  'title-length',
  'title-no-bare-issue',
  'section-problem',
  'section-change',
  'section-verification',
  'no-credentials',
  'no-gh-hint',
  'provenance-in-body',
  'unclosed-code-fence',
  'provenance-marker',
  'provenance-format',
  'provenance-harness',
  'provenance-version',
  'provenance-models',
  'provenance-session',
  'provenance-ids',
  'provenance-role',
  'provenance-scope-fields',
] as const

export type ValidatorRuleId = (typeof VALIDATOR_RULE_IDS)[number]

export interface ValidationError {
  rule: ValidatorRuleId
  message: string
}

export interface PrValidationResult {
  valid: boolean
  errors: ValidationError[]
  provenanceFields: string[]
  provenance?: string
}

export const MAX_TITLE_LENGTH = 72
const BARE_ISSUE_RE =
  /^(?:(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+)?(?:[\w.-]+\/[\w.-]+)?#\d+$/i
const HEADING_RE = /^##\s+(.+?)\s*$/

/** The `##` sections every description needs, as the tool descriptions and errors name them. */
export const REQUIRED_SECTIONS: ReadonlyArray<{ heading: string; rule: ValidatorRuleId }> = [
  { heading: 'Problem', rule: 'section-problem' },
  { heading: 'Change', rule: 'section-change' },
  { heading: 'Verification', rule: 'section-verification' },
]

function parseSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string[]>()
  let current: string | undefined
  let fenceChar = ''
  let fenceLen = 0
  const stripComments = createCommentStripper()
  for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = fenceChar === '' ? stripComments(raw) : raw
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceChar === '') {
      if (fence) {
        fenceChar = fence[1]![0]!
        fenceLen = fence[1]!.length
        continue
      }
      const match = HEADING_RE.exec(line)
      if (match) {
        current = match[1]!.toLowerCase()
        if (!sections.has(current)) sections.set(current, [])
        continue
      }
    } else if (
      fence &&
      fence[1]![0] === fenceChar &&
      fence[1]!.length >= fenceLen &&
      line.trim() === fence[1]!
    ) {
      fenceChar = ''
      fenceLen = 0
      continue
    }
    if (current !== undefined) {
      sections.get(current)!.push(line)
    }
  }
  const result = new Map<string, string>()
  for (const [key, lines] of sections) {
    result.set(key, lines.join('\n').trim())
  }
  return result
}

export function validatePr(input: {
  title: string
  body: string
  provenanceSection: string
  extraFields: readonly string[]
}): PrValidationResult {
  const errors: ValidationError[] = []
  const trimmedTitle = input.title.trim()

  if (trimmedTitle === '' || /[\r\n]/.test(input.title)) {
    errors.push({
      rule: 'title-required',
      message: 'Pull request title must be a non-empty single line.',
    })
  } else {
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      errors.push({
        rule: 'title-length',
        message: `Pull request title must be at most ${MAX_TITLE_LENGTH} characters (got ${trimmedTitle.length}).`,
      })
    }
    if (BARE_ISSUE_RE.test(trimmedTitle)) {
      errors.push({
        rule: 'title-no-bare-issue',
        message: 'Pull request title must describe the change, not only reference an issue.',
      })
    }
  }

  const sections = parseSections(input.body)
  for (const { heading, rule } of REQUIRED_SECTIONS) {
    const content = sections.get(heading.toLowerCase())
    if (content === undefined || content === '') {
      errors.push({
        rule,
        message: `Description must include a non-empty \`## ${heading}\` section.`,
      })
    }
  }

  if (
    containsCredential(input.title) ||
    containsCredential(input.body) ||
    containsCredential(input.provenanceSection)
  ) {
    errors.push({
      rule: 'no-credentials',
      message: 'Title, description, and provenance section must not contain credentials or tokens.',
    })
  }

  if (hasGhHint(input.body)) {
    errors.push({
      rule: 'no-gh-hint',
      message:
        'Description must not carry the `gh event listen` hint that `gh` prints on stderr. Remove the block (the `hint:` line and the indented lines under it), and keep stderr out of the body file.',
    })
  }

  if (hasUnclosedFence(input.body)) {
    errors.push({
      rule: 'unclosed-code-fence',
      message:
        'Description must not end inside an unclosed code fence; the provenance section would land inside it.',
    })
  }

  if (
    stripCodeFences(input.body)
      .split('\n')
      .some((line) => [PROVENANCE_MARKER, PROVENANCE_END_MARKER].includes(line.trimEnd()))
  ) {
    errors.push({
      rule: 'provenance-in-body',
      message:
        'Description must not carry a stray or hand-written supervisor provenance marker (opening or closing); a complete section copied from the current description is replaced.',
    })
  }

  const provenance = validateProvenanceSection(input.provenanceSection, input.extraFields)
  errors.push(...provenance.errors)

  const provenanceFields = [...CORE_PROVENANCE_FIELDS, ...input.extraFields]
  const valid = errors.length === 0
  return {
    valid,
    errors,
    provenanceFields,
    ...(valid ? { provenance: input.provenanceSection } : {}),
  }
}
