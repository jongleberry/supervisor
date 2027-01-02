import { readFile } from 'node:fs/promises'
import { lastWaitPath, recordEvents } from './hook-harness.js'
import { get, isObject, type Json } from '../lib/json.js'
import { expectArray, expectObject, parseJson, updateState } from './store.js'

/** Store the cursor and the seen event ids from the last wait result. */
export async function advanceWaitCursor(
  dir: string,
): Promise<{ events: number; cursorAdvanced: boolean }> {
  return await updateState(dir, async (state) => {
    const path = lastWaitPath(dir)
    const last = expectObject(parseJson(await readFile(path, 'utf8'), path), path)
    const ids: Json[] = []
    for (const event of expectArray(get(last, 'events') ?? [], `${path} events`)) {
      if (isObject(event) && event.id !== undefined) {
        ids.push(event.id)
      }
    }
    const cursor = get(last, 'cursor') ?? null
    recordEvents(state, ids, cursor)
    return { events: ids.length, cursorAdvanced: Boolean(cursor) }
  })
}
