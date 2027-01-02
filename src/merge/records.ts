import { get, isObject, type Json, type JsonObject } from '../lib/json.js'
import { expectArray, loadState } from '../state/store.js'

/** Which merge records to list; with neither, all of them. */
export interface MergeRecordFilter {
  /** `<owner>/<repo>`, in any case. */
  repo?: string | undefined
  /** Text that the purpose of one of the record's rules contains, in any case. */
  rule?: string | undefined
}

function hasRule(record: JsonObject, text: string): boolean {
  const rules = Array.isArray(record.rules) ? record.rules : []
  return rules.some(
    (rule) =>
      isObject(rule) &&
      typeof rule.purpose === 'string' &&
      rule.purpose.toLowerCase().includes(text.toLowerCase()),
  )
}

/** The merge records in the state directory `dir`, oldest first. Takes no lock. */
export async function listMergeRecords(
  dir: string,
  { repo, rule }: MergeRecordFilter = {},
): Promise<Json[]> {
  const prefix = `${repo}#`.toLowerCase()
  const state = await loadState(dir)
  return expectArray(get(state, 'mergeRecords') ?? [], 'mergeRecords').filter((record) => {
    const pr = isObject(record) && typeof record.pr === 'string' ? record.pr : ''
    const inRepo = repo === undefined || pr.toLowerCase().startsWith(prefix)
    return inRepo && (rule === undefined || (isObject(record) && hasRule(record, rule)))
  })
}
