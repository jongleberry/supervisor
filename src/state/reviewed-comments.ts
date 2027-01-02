import { REPOSITORY } from './context.js'
import { isObject, put, type Json, type JsonObject } from '../lib/json.js'
import { arrayField, expectArray, objectField, StateError, updateState } from './store.js'

function commentId(value: Json): number {
  const id = Math.trunc(Number(isObject(value) ? value.id : value))
  if (value === null || !Number.isFinite(id)) {
    throw new StateError(`reviewed: ${JSON.stringify(value)} is not a comment id`)
  }
  return id
}

/** `Date` rolls 2026-02-30 over to March; a time must name a day that exists. */
function realCalendarDate(text: string): boolean {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(text) ?? []
  if (year === undefined) {
    return false
  }
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  return date.toISOString().slice(0, 10) === `${year}-${month}-${day}`
}

/** Drop entries harvested before `cutoff`; an entry with no readable `harvestedAt` is kept. */
function pruneBefore(comments: JsonObject, text: string): void {
  const cutoff = Date.parse(text)
  if (Number.isNaN(cutoff) || !realCalendarDate(text)) {
    throw new StateError(`reviewed: --prune-before '${text}' is not a time`)
  }
  for (const [repository, ids] of Object.entries(comments)) {
    const kept = expectArray(ids, `reviewedComments.${repository}`).filter(
      (entry) =>
        !isObject(entry) ||
        typeof entry.harvestedAt !== 'string' ||
        !(Date.parse(entry.harvestedAt) < cutoff),
    )
    put(comments, repository, kept)
  }
}

/** What to change in the harvested comments. */
export interface ReviewedComments {
  /** Comment ids to add per `<owner>/<repo>`: numbers, or objects with an `id`. */
  added?: JsonObject | undefined
  /** Drop the entries harvested before this ISO time. */
  pruneBefore?: string | undefined
}

/**
 * Add harvested comment ids, skipping known ones, and then drop old entries, in one update. Returns
 * how many comments each repository has.
 */
export async function recordReviewedComments(
  dir: string,
  { added = {}, pruneBefore: cutoff }: ReviewedComments,
  now: () => string,
): Promise<Record<string, number>> {
  return await updateState(dir, (state) => {
    const comments = objectField(state, 'reviewedComments')
    for (const [repository, ids] of Object.entries(added)) {
      if (!REPOSITORY.test(repository)) {
        throw new StateError(`reviewed: '${repository}' must look like owner/repo`)
      }
      const current = arrayField(comments, repository, `reviewedComments.${repository}`)
      const have = new Set(current.map(commentId))
      for (const id of expectArray(ids, `reviewed --file ${repository}`).map(commentId)) {
        if (!have.has(id)) {
          current.push({ id, harvestedAt: now() })
          have.add(id)
        }
      }
    }
    if (cutoff !== undefined) {
      pruneBefore(comments, cutoff)
    }
    const counts: Record<string, number> = {}
    for (const [repository, ids] of Object.entries(comments)) {
      put(counts, repository, expectArray(ids, `reviewedComments.${repository}`).length)
    }
    return counts
  })
}
