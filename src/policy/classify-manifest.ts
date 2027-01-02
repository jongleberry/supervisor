import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ClassifierOutput } from '../diffcheck/types.js'
import { isObject } from '../lib/json.js'

/** What was written for one classifier, or why nothing was. */
export type ManifestEntry =
  | {
      name: string
      /** Where the result goes in the classifiers file; `repo/<name>` when not set. */
      key?: string
      input: string
      answer: string
      model: string
      outputs: Record<string, ClassifierOutput>
    }
  | { name: string; key?: string; error: string; oversized?: true }

export interface Manifest {
  pull: { repository: string; number: number; head: string }
  classifiers: ManifestEntry[]
  /** Set when at least one loaded policy names `claude/code_review`. */
  codeReview?: true
}

/** Written beside a hit's answer path when its reply was refused; a later allowed reply removes it. */
export const REFUSED = '.refused'

/** Where the entry's result goes: its own key, else `repo/<name>`. */
export const resultKey = (entry: ManifestEntry): string =>
  ('key' in entry && entry.key) || `repo/${entry.name}`

/** The manifest's path in the directory `prepareClassifiers` wrote. */
export const manifestPath = (out: string): string => join(out, 'manifest.json')

export async function readManifest(out: string): Promise<Manifest> {
  const raw = JSON.parse(await readFile(manifestPath(out), 'utf8')) as unknown
  if (!isObject(raw) || !isObject(raw.pull) || !Array.isArray(raw.classifiers)) {
    throw new Error('manifest.json is not a classify-prepare manifest')
  }
  return raw as unknown as Manifest
}
