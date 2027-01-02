import { parseArgs } from 'node:util'
import { dumpsIndented, get } from '../lib/json.js'
import { need, TEXT, UsageError } from '../state/context.js'
import { FIELDS } from '../state/schema.js'
import { loadState, parseJson, StateError, withStateLock } from '../state/store.js'
import { appendValue, removeValue, setValue } from '../state/values.js'
import type { StateContext } from './state-context.js'

/**
 * The keys of a path. One argument is split on dots. Several arguments are one key each, so a key
 * can contain a dot. A repository key (`<owner>/<repo>`, the only keys with a slash) can contain
 * one, so a dotted path that continues after a repository key cannot be split and is refused
 * rather than guessed at. An unknown field is left for the state functions to refuse.
 */
function pathKeys(given: string[]): string[] {
  if (given.length === 0) {
    throw new UsageError('a path is required')
  }
  if (given.length > 1) {
    return given
  }
  const keys = given[0]!.split('.')
  if (!Object.hasOwn(FIELDS, keys[0]!) || !keys.every(Boolean)) {
    // Kept whole, so the refusal shows the path as it was written.
    return given
  }
  if (keys.slice(0, -1).some((key) => key.includes('/'))) {
    throw new StateError(
      `supervisor state: '${given[0]}' is ambiguous: a repository name can contain a dot. ` +
        'Pass each key as its own argument, with spaces in place of the dots between keys',
    )
  }
  return keys
}

function onePath(args: string[], options: Record<string, typeof TEXT>) {
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true })
  const keys = pathKeys(positionals)
  return { values, keys, path: keys.join('.') }
}

export async function runSet(args: string[], ctx: StateContext): Promise<void> {
  const { values, keys, path } = onePath(args, { json: TEXT })
  const value = parseJson(need(values.json, 'json'), '--json')
  await setValue(ctx.dir, keys, value)
  ctx.print({ [path]: value })
}

export async function runAppend(args: string[], ctx: StateContext): Promise<void> {
  const { values, keys, path } = onePath(args, { json: TEXT, keep: TEXT })
  const value = parseJson(need(values.json, 'json'), '--json')
  if (values.keep !== undefined && !/^-?\d+$/.test(values.keep)) {
    throw new UsageError(`--keep: invalid integer '${values.keep}'`)
  }
  ctx.print({ [path]: await appendValue(ctx.dir, keys, value, Number(values.keep ?? 0)) })
}

export async function runRemove(args: string[], ctx: StateContext): Promise<void> {
  const { keys, path } = onePath(args, {})
  ctx.print({ [path]: (await removeValue(ctx.dir, keys)) ? 'removed' : 'absent' })
}

export async function runShow(args: string[], ctx: StateContext): Promise<void> {
  const { positionals } = parseArgs({ args, options: {}, allowPositionals: true })
  if (positionals.length > 1) {
    throw new UsageError(`unexpected arguments: ${positionals.slice(1).join(' ')}`)
  }
  const state = await withStateLock(ctx.dir, () => loadState(ctx.dir))
  const key = positionals[0]
  const value = key === undefined ? Object.keys(state).sort() : (get(state, key) ?? null)
  ctx.write(`${dumpsIndented(value)}\n`)
}
