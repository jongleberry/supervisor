import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { INPUT_TOO_LARGE, MAX_INPUT_BYTES } from '../diffcheck/classifier-input.js'
import { askedQuestion, type ExclusionScope } from '../diffcheck/index.js'
import { diffFindings } from '../policy/facts-diff.js'
import type { ManifestEntry } from './policy-classify.js'
import { REFUSED } from './policy-classify-collect.js'

/**
 * One input and one manifest entry per uncertain diff hit, from the built-in definition and never one
 * a repository holds. Nothing is written when the diff has an escalating hit: no question is asked then.
 * The entry's `key` is where its result goes in the classifiers file.
 */
export async function hitEntries(
  diff: string,
  out: string,
  scope?: ExclusionScope,
): Promise<ManifestEntry[]> {
  const entries: ManifestEntry[] = []
  for (const hit of diffFindings(diff, scope).uncertain) {
    const { key, model, outputs, input: text } = askedQuestion(hit)
    const name = key.slice('supervisor/'.length).replace('#', '-')
    const input = join(out, `${name}.md`)
    const answer = join(out, `${name}.answer.json`)
    if (Buffer.byteLength(text) > MAX_INPUT_BYTES) {
      entries.push({ name, key, error: INPUT_TOO_LARGE, oversized: true })
      continue
    }
    await writeFile(input, text)
    await rm(answer, { force: true })
    await rm(`${answer}${REFUSED}`, { force: true })
    entries.push({ name, key, input, answer, model, outputs })
  }
  return entries
}
