import { join } from 'node:path'
import { loadClassifierDef } from './classifier-def.js'
import type { FoundClassifier } from './classify-find.js'

/** The definition as a comparable string, or why it cannot be loaded. */
async function definition(
  classifiers: string,
  name: string,
): Promise<{ text: string } | { problem: string }> {
  try {
    return { text: JSON.stringify(await loadClassifierDef(classifiers, name)) }
  } catch (err) {
    return { problem: `${join(classifiers, name)}: ${(err as Error).message}` }
  }
}

/**
 * Why a classifier named by several policy files cannot be judged, or undefined. Only one definition
 * is put to the classifier, so another policy's definition that differs (its outputs, model or
 * prompt) would have its criteria silently dropped. Identical definitions are fine. Every folder
 * that names it must hold a valid definition: one that is missing or invalid is an error naming
 * that folder. A classifier named by one policy file is checked elsewhere.
 */
export async function definitionConflict(found: FoundClassifier): Promise<string | undefined> {
  if (found.others.length === 0) return undefined
  const all = await Promise.all(
    [found.classifiers, ...found.others].map((dir) => definition(dir, found.name)),
  )
  const texts: string[] = []
  for (const entry of all) {
    if ('problem' in entry) return `repo/${found.name} has no valid definition in ${entry.problem}`
    texts.push(entry.text)
  }
  const differing = texts.findIndex((text) => text !== texts[0])
  if (differing < 0) return undefined
  const dirs = [found.classifiers, ...found.others].map((dir) => join(dir, found.name))
  return `repo/${found.name} is defined differently in ${dirs[0]} and ${dirs[differing]}; a pull request has one classifier, so the definitions must match`
}
