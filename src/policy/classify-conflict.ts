import { join } from 'node:path'
import { loadClassifierDef } from './classifier-def.js'
import type { FoundClassifier } from './classify-find.js'

async function definition(classifiers: string, name: string): Promise<string | undefined> {
  const def = await loadClassifierDef(classifiers, name).catch(() => undefined)
  return def && JSON.stringify(def)
}

/**
 * Why a classifier named by several policy files cannot be judged, or undefined. Only one definition
 * is put to the classifier, so another policy's definition that differs (its outputs, model or
 * prompt) would have its criteria silently dropped. Identical definitions are fine. A folder that
 * is missing or invalid is reported on its own, not here.
 */
export async function definitionConflict(found: FoundClassifier): Promise<string | undefined> {
  if (found.others.length === 0) return undefined
  const first = await definition(found.classifiers, found.name)
  for (const other of found.others) {
    const next = await definition(other, found.name)
    if (first !== undefined && next !== undefined && first !== next) {
      const dirs = [found.classifiers, other].map((dir) => join(dir, found.name))
      return `repo/${found.name} is defined differently in ${dirs.join(' and ')}; a pull request has one classifier, so the definitions must match`
    }
  }
  return undefined
}
