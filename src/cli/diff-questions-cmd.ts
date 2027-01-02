import { parseArgs } from 'node:util'
import { diffQuestions, formatHit, type AskedQuestion } from '../diffcheck/index.js'
import { diffTarget, readTarget } from './diff-target.js'
import type { CliIo } from './run.js'

const DIFF_QUESTIONS_HELP = `Usage:
  supervisor diff-questions <owner>/<repo> <pr> [--json]
  supervisor diff-questions --diff <file> [--json]

Lists the questions that a pull request's diff, or a unified diff file, raises for a small
classifier. Each is about one concern in the tests, such as retries or skips. Nothing is asked here.
"supervisor policy classify-prepare" writes the questions of a pull request to be answered, and asks
none while "supervisor diff-check" has a hit that goes to a person.

A test change that cannot be shown to a classifier whole is listed too: it goes to a person.

  --json        Print {questions, escalated}. Each question has its name, key, rule, description,
                file, model, outputs (the answers it allows) and input (all the classifier reads)
  -h, --help    Show help

Exit codes: 0 the diff was read, 2 it could not be read.
`

const questionLine = ({ name, model, file, text, description }: AskedQuestion): string =>
  `${name} (${model}): ${file}${text ? ` ${text}` : ''}: ${description}`

export async function runDiffQuestions(argv: string[], io: CliIo): Promise<number> {
  const usage = (message: string): number => {
    io.stderr(`${message}\n${DIFF_QUESTIONS_HELP}`)
    return 2
  }
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        diff: { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (err) {
    return usage((err as Error).message)
  }
  if (parsed.values.help) {
    io.stdout(DIFF_QUESTIONS_HELP)
    return 0
  }
  const target = diffTarget(parsed.positionals, parsed.values.diff)
  if (typeof target === 'string') return usage(target)
  try {
    const found = diffQuestions(await readTarget(target, io))
    const lines = [
      ...found.questions.map(questionLine),
      ...found.escalated.map((hit) => `goes to a person: ${formatHit(hit)}`),
    ]
    const text = lines.length === 0 ? 'No questions.' : lines.join('\n')
    io.stdout(`${parsed.values.json ? JSON.stringify(found, null, 2) : text}\n`)
    return 0
  } catch (err) {
    io.stderr(`${(err as Error).message}\n`)
    return 2
  }
}
