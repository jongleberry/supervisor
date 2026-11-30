import { writeFile } from 'node:fs/promises'
import { checkAnswer } from '../policy/classifier-answer.js'
import { readManifest } from './policy-classify-collect.js'
import type { ClassifyArgs } from './policy-classify.js'
import type { CliIo } from './run.js'

const OPTIONS = ['--out', '--name', '--json']

/**
 * Checks one classifier's reply against the outputs its definition allows and, only if it is
 * allowed, writes it to the manifest's answer path. A refused reply writes nothing and exits 1.
 * `classify-collect` checks the file again, so this is an early refusal, not a second authority.
 */
export async function answerClassifier(args: ClassifyArgs, io: CliIo): Promise<number | string> {
  const extra = [...args.values.keys()].find((key) => !OPTIONS.includes(key))
  const name = args.values.get('--name')
  const reply = args.values.get('--json')
  if (args.positionals.length > 0 || extra !== undefined || args.supervisorPolicy) {
    return 'classify-answer takes only --out, --name and --json.'
  }
  if (name === undefined || reply === undefined) return '--name and --json are required.'
  const refuse = (reason: string): number => {
    io.stderr(`repo/${name}: reply refused, nothing written: ${reason}\n`)
    return 1
  }
  const entry = (await readManifest(args.out)).classifiers.find((c) => c.name === name)
  if (!entry) return refuse('it is not a classifier in the manifest')
  if ('error' in entry) return refuse(`it has no input: ${entry.error}`)
  const checked = checkAnswer(entry.outputs, reply)
  if (typeof checked === 'string') return refuse(checked)
  await writeFile(entry.answer, reply)
  io.stdout(`${entry.answer}\n`)
  return 0
}
