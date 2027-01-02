import { readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { checkAnswer } from './classifier-answer.js'
import { readManifest, REFUSED, resultKey } from './classify-manifest.js'

export interface AnswerRequest {
  /** The directory `prepareClassifiers` wrote. */
  out: string
  /** The classifier's `name` in the manifest, or the key its result goes under. */
  name: string
  /** A file inside `out` that holds the reply. */
  replyFile: string
}

/** Where the allowed reply was written, or why it was refused and nothing was. */
export type AnswerOutcome = { key: string; answer: string } | { key: string; refused: string }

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
 * bytes to the manifest's answer path. A refused reply writes no answer.
 * `collectClassifiers` checks the file again, so this is an early refusal, not a second authority.
 */
export async function answerClassifier(request: AnswerRequest): Promise<AnswerOutcome> {
  const { out, name, replyFile } = request
  const entry = (await readManifest(out)).classifiers.find(
    (c) => c.name === name || resultKey(c) === name,
  )
  if (!entry) return { key: `repo/${name}`, refused: 'it is not a classifier in the manifest' }
  const key = resultKey(entry)
  if ('error' in entry) return { key, refused: `it has no input: ${entry.error}` }
  const marker = `${entry.answer}${REFUSED}`
  const reply = await readReply(out, replyFile)
  const reason = 'error' in reply ? reply.error : checkAnswer(entry.outputs, reply.text)
  if (typeof reason === 'string') {
    // A hit answered badly is marked, so `collectClassifiers` escalates it instead of asking again.
    if (entry.key) await writeFile(marker, `${reason}\n`)
    return { key, refused: reason }
  }
  await rm(marker, { force: true })
  await writeFile(entry.answer, (reply as { text: string }).text)
  return { key, answer: entry.answer }
}
