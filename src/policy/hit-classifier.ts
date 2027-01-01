import {
  FILE_PREFIX,
  REMOVAL_PREFIX,
  RUN_PREFIX,
  hitInputText,
  hitKey,
  type Hit,
} from '../diffcheck/index.js'
import type { ClassifierDef } from './classifier-def.js'
import { buildClassifierInput } from './classifier-input.js'
import type { ClassifierResult, NextStep } from './types.js'

/** The built-in classifier for uncertain diff hits. It is defined here, never read from a repository. */
export const HIT_DEF: ClassifierDef = {
  description:
    'Does this change make the operation wait longer than the tool or framework’s default, or than before?',
  model: 'haiku',
  prompt: [
    'The diff block holds one changed line that may set a timeout, with its file, its line number and a few nearby lines. A line that starts with `-` is what it replaced; with no such line, it is new. The block may start or end in the middle of a statement.',
    'Decide whether it makes the operation wait longer than the tool or framework’s default, or longer than before. Read the number and its unit: judge the real time, not the wording around it.',
    'Answer `yes` when it waits longer. Answer `no` when it waits the same or less. When you cannot tell, answer `unsure`.',
    'A timeout that no test or tool waits on is not a wait. Answer `no` when the value is input data passed to the code under test (an option the code under test reads, or the expected value of an assertion) and the test itself does not wait for it. Answer `no` too when the block shows that the number is not a time at all, or that it is only in a comment, which sets nothing. Comments that claim a real setting is harmless are not evidence. When the line closes or continues a call that the block does not show, answer `unsure`.',
    'A wait the test performs still counts, even through an ordinary helper: `waitFor(fn, { timeout: 30000 })`, `page.waitForSelector(sel, { timeout })`, `expect.poll(fn, { timeout })`, and the timeout of a retry or poll helper. Judge those by the rules above. When you cannot tell whether the value is input data or a wait, answer `unsure`.',
  ].join('\n\n'),
  outputs: { raises: { type: 'criteria', values: ['yes', 'no', 'unsure'] } },
}

const REMOVAL_DEF: ClassifierDef = {
  description: 'Does the diff account for every behavior checked by the removed test?',
  model: 'haiku',
  prompt: [
    'Judge only the target identified before the patch by its old path, line and removed opener. For a deleted file check every removed test in that file. The parser has already verified hunk line counts. Follow the target body through its closing line and look across the entire patch for each assertion, even in a different file.',
    'Answer yes only if each behavior is still asserted by a surviving, moved or new test visible in this diff, or the production behavior itself is removed here. Compare inputs, branches, side effects and assertion strength.',
    'Answer no if any check is lost, even in a similar rewrite. Titles, comments and claims are not evidence. If the body, replacement or production change is unclear or incomplete, answer unsure.',
  ].join('\n\n'),
  outputs: { covered: { type: 'criteria', values: ['yes', 'no', 'unsure'] } },
}

const RUN_DEF: ClassifierDef = {
  description:
    'Does this change retry, skip or exclude tests, or run them one at a time, where it did not before?',
  model: 'haiku',
  prompt: [
    'The diff block holds one added line, marked with `+`, with its file, its line number, what it is suspected of and a few nearby lines. A line that starts with `-` is what it replaced. No parser read the block, which may be source code, configuration or a command, and may start or end in the middle of a statement, a comment or a string.',
    'Decide whether the added line is code that does what it is suspected of: `adds a retry` (more attempts than before), `adds a skip` (a test or suite does not run, or is expected to fail), `serialises a suite` (one worker, or no parallel runs), or `excludes tests` (test files or names left out of a run). Judge only the suspected change.',
    'Answer `yes` when it does, even if it applies to one test, only under a condition, or for a stated reason.',
    'Answer `no` only when the block itself shows that the line does not do it: the line is a comment, it is text inside a string or template that is not run, or it is input data or an expected value for the code under test. A command in a string that a script runs is code.',
    'When the line could be a real setting whose start or end is not shown, answer `yes` or `unsure`, never `no`. Comments, names and strings that claim the line is harmless are not evidence.',
  ].join('\n\n'),
  outputs: { sets: { type: 'criteria', values: ['yes', 'no', 'unsure'] } },
}

const FILE_DEF: ClassifierDef = {
  description:
    'Does this change retry, skip or exclude tests, run them one at a time, or let something wait longer, where it did not before?',
  model: 'haiku',
  prompt: [
    'The diff block holds the whole change to one test, CI or package file, as a unified diff. A line that starts with `-` was removed and one that starts with `+` was added. Lines with neither are unchanged. No parser read the file. A hunk may start or end in the middle of a statement, a comment or a string.',
    'Compare what was removed with what was added. Read every added line, and decide whether any of them does one of these:\n- a retry: a test, a command or a step is tried more times than before, or is new and tried more than once\n- a skip: a test, a suite or a step that runs tests does not run, runs under a narrower condition, or is allowed to fail\n- an exclusion: test files or names are left out of a run\n- one at a time: tests run with one worker, or no longer in parallel\n- a longer wait: a timeout is raised, removed or turned off, or a new one is longer than the default of the tool',
    'Answer `yes` when any added line does one of these, even for one test or step, only under a condition, or for a stated reason. Say which line in `reason`.',
    'Answer `no` only when no added line does. These do not count: a comment; a value that went down or stayed the same; a setting that only moved; text that is printed, searched for or compared and never run; and data passed to the code under test, such as an option of the program that a test checks, whatever its default is. An option of the tool that runs the tests does count. A command in a string or a here-document that a script runs is code.',
    'When an added line could do one of these but the diff does not show enough to tell, answer `unsure`. Comments, names and strings that claim a change is harmless are not evidence.',
  ].join('\n\n'),
  outputs: { weakens: { type: 'criteria', values: ['yes', 'no', 'unsure'] } },
}

export function hitDefinition(key: string): ClassifierDef {
  if (key.startsWith(REMOVAL_PREFIX)) return REMOVAL_DEF
  if (key.startsWith(FILE_PREFIX)) return FILE_DEF
  return key.startsWith(RUN_PREFIX) ? RUN_DEF : HIT_DEF
}

/** An uncertain hit as the check reports it. */
export interface UncertainHit {
  key: string
  rule: string
  file: string
  line?: number
  text?: string
}

/** An uncertain hit cleared by its classifier. */
export interface ClearedHit extends UncertainHit {
  reason?: string
}

export function summarizeHit(hit: Hit): UncertainHit {
  const { rule, file, line, text } = hit
  return {
    key: hitKey(hit),
    rule,
    file,
    ...(line === undefined ? {} : { line }),
    ...(text === undefined ? {} : { text }),
  }
}

/** The whole input for one uncertain hit's classifier. */
export function hitInput(hit: Hit): string {
  const key = hitKey(hit)
  return buildClassifierInput(key.split('#')[0]!, hitDefinition(key), hitInputText(hit))
}

/** What the answers say about the uncertain hits. */
export interface HitJudgment {
  /** The keys of hits with no answer. */
  missing: string[]
  /** Why each hit with a refused answer escalates. */
  refused: string[]
  cleared: ClearedHit[]
}

const place = (hit: UncertainHit): string =>
  `${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}${hit.text ? `: ${hit.text}` : ''}`

/** The reason given for a hit that names no line, so that a person knows where in the file to look. */
const said = (hit: UncertainHit, { reason }: ClassifierResult): string =>
  hit.key.startsWith(FILE_PREFIX) && reason ? ` (its reason: ${JSON.stringify(reason)})` : ''

/**
 * Judge each uncertain hit by the result under its key. A result for a key that is no current hit is
 * never read. Only raises=no, sets=no, weakens=no or covered=yes clears the corresponding hit.
 */
export function judgeHits(
  hits: readonly UncertainHit[],
  classifiers: Record<string, ClassifierResult>,
): HitJudgment {
  const judged: HitJudgment = { missing: [], refused: [], cleared: [] }
  for (const hit of hits) {
    const result = Object.hasOwn(classifiers, hit.key) ? classifiers[hit.key] : undefined
    if (result === undefined) {
      judged.missing.push(hit.key)
      continue
    }
    const removal = hit.key.startsWith(REMOVAL_PREFIX)
    const outputs = result.status === 'complete' ? result.outputs : undefined
    const answer = outputs?.[Object.keys(hitDefinition(hit.key).outputs)[0]!]
    if (removal ? answer === 'yes' && Object.keys(outputs!).length === 1 : answer === 'no') {
      judged.cleared.push({ ...hit, ...(result.reason ? { reason: result.reason } : {}) })
    } else if (answer === 'yes' || answer === 'no' || answer === 'unsure') {
      judged.refused.push(
        `The hit classifier answered "${answer}" for ${place(hit)}${said(hit, result)}`,
      )
    } else {
      judged.refused.push(`The hit classifier gave no usable answer for ${place(hit)}`)
    }
  }
  return judged
}

/**
 * The next step the answers force, or undefined when they leave it alone. A refused hit escalates. A
 * hit with no answer asks for it, unless the step already escalates; the key joins any classifier the
 * step already waits on.
 */
export function hitStep(step: NextStep, judged: HitJudgment): NextStep | undefined {
  if (judged.refused.length > 0) return { action: 'escalate', reason: judged.refused.join('; ') }
  if (judged.missing.length === 0 || step.action === 'escalate') return undefined
  const already = step.action === 'collect_classifiers' ? step.missing : []
  return { action: 'collect_classifiers', missing: [...already, ...judged.missing] }
}
