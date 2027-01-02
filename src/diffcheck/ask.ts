import { buildClassifierInput } from './classifier-input.js'
import { classifierPatch, type ClassifierOutput, type Hit } from './types.js'
import { hitKey, uncertainOf } from './question-hits.js'
import { questionId, questionOf } from './questions.js'
import { scanDiff } from './scan.js'

/** One question a diff raises, ready to give to a classifier. */
export interface AskedQuestion {
  /** The question's name, such as `test-retries`. */
  name: string
  /** Where its answer goes. It changes with what the classifier is shown. */
  key: string
  /** What a yes means. */
  rule: string
  description: string
  /** The first file the question is about. */
  file: string
  /** How many more files it is about, when there are any. */
  text?: string
  /** The model the question is written for. */
  model: string
  /** The answers the classifier may give. */
  outputs: Record<string, ClassifierOutput>
  /** All the classifier reads: the question and the part of the diff it is about. */
  input: string
}

/** The question an uncertain hit asks. */
export function askedQuestion(hit: Hit): AskedQuestion {
  const key = hitKey(hit)
  const question = questionOf(key)!
  const { description, model, outputs } = question.def
  return {
    name: question.name,
    key,
    rule: hit.rule,
    description,
    file: hit.file,
    ...(hit.text === undefined ? {} : { text: hit.text }),
    model,
    outputs,
    input: buildClassifierInput(questionId(question), question.def, hit[classifierPatch]!),
  }
}

/** The questions a diff raises, and the test changes that go to a person without one. */
export interface DiffQuestions {
  questions: AskedQuestion[]
  escalated: Hit[]
}

/**
 * The questions a diff raises, whatever its other hits are. `escalated` holds each test change that no
 * classifier can be shown whole, so an empty `questions` alone does not mean there is nothing to ask.
 */
export function diffQuestions(diff: string): DiffQuestions {
  const hits = scanDiff(diff, ['tradeoff'])
  return {
    questions: uncertainOf(hits).map(askedQuestion),
    escalated: hits.filter(({ answer }) => answer === 'escalate'),
  }
}
