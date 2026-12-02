import { readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { checkAnswer } from '../policy/classifier-answer.js'
import { readManifest, REFUSED, resultKey } from './policy-classify-collect.js'
import type { ClassifyArgs } from './policy-classify.js'
import type { CliIo } from './run.js'

const OPTIONS = ['--out', '--name', '--reply-file']

/** The reply file's text, or why it cannot be read: it must be a file inside the out directory. */
async function readReply(out: string, file: string): Promise<{ text: string } | { error: string }> {
  try {
    const [root, path] = await Promise.all([realpath(out), realpath(resolve(file))])
    const inside = relative(root, path)
    if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      return { error: 'the reply file is not inside --out' }
    }
    return { text: await readFile(path, 'utf8') }
  } catch {
    return { error: 'the reply file cannot be read' }
  }
}

/**
 * Checks one classifier's reply, read from a file so it never passes through a shell command
 * line, against the outputs its definition allows and, only if it is allowed, writes the same
 * bytes to the manifest's answer path. A refused reply writes nothing and exits 1.
 * `classify-collect` checks the file again, so this is an early refusal, not a second authority.
 */
export async function answerClassifier(args: ClassifyArgs, io: CliIo): Promise<number | string> {
  const extra = [...args.values.keys()].find((key) => !OPTIONS.includes(key))
  const name = args.values.get('--name')
  const replyFile = args.values.get('--reply-file')
  if (args.positionals.length > 0 || extra !== undefined || args.supervisorPolicy) {
    return 'classify-answer takes only --out, --name and --reply-file.'
  }
  if (name === undefined || replyFile === undefined) return '--name and --reply-file are required.'
  let label = `repo/${name}`
  const refuse = (reason: string): number => {
    io.stderr(`${label}: reply refused, nothing written: ${reason}\n`)
    return 1
  }
  const entry = (await readManifest(args.out)).classifiers.find(
    (c) => c.name === name || resultKey(c) === name,
  )
  if (entry) label = resultKey(entry)
  if (!entry) return refuse('it is not a classifier in the manifest')
  if ('error' in entry) return refuse(`it has no input: ${entry.error}`)
  const marker = `${entry.answer}${REFUSED}`
  const reply = await readReply(args.out, replyFile)
  const reason = 'error' in reply ? reply.error : checkAnswer(entry.outputs, reply.text)
  if (typeof reason === 'string') {
    // A hit answered badly is marked, so `classify-collect` escalates it instead of asking again.
    if (entry.key) await writeFile(marker, `${reason}\n`)
    return refuse(reason)
  }
  await rm(marker, { force: true })
  await writeFile(entry.answer, (reply as { text: string }).text)
  io.stdout(`${entry.answer}\n`)
  return 0
}
