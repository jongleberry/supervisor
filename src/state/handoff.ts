import { parseLedger } from '../ci/ledger.js'
import { mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DEFAULT_TTL_MINUTES } from './commands-sweep.js'
import { dumpsIndented, isObject, type JsonObject } from '../lib/json.js'
import { fieldProblem } from './schema.js'
import { expectObject, loadState, parseJson, withStateLock } from './store.js'

const files = ['state.json', 'ci-ledger.json', 'hh-last.json']

function checkIdle(state: JsonObject, now: Date): void {
  const sweep = state.sweep
  if (
    isObject(sweep) &&
    typeof sweep.startedAt === 'string' &&
    now.getTime() - Date.parse(sweep.startedAt) < DEFAULT_TTL_MINUTES * 60000
  ) {
    throw new Error('live sweep claim; wait for sweep-done')
  }
}

export async function localIdle(dir: string, now: Date): Promise<void> {
  checkIdle(await loadState(dir), now)
}

async function optional(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Use the source clock for expiry. Preview never creates a lock or directory. */
export async function snapshot(
  dir: string,
  now: () => Date,
  preview: boolean,
): Promise<JsonObject> {
  const read = async (): Promise<JsonObject> => {
    const state = await readFile(join(dir, 'state.json'), 'utf8')
    checkIdle(expectObject(parseJson(state, 'state.json'), 'state.json'), now())
    return {
      stateDir: await realpath(dir),
      'state.json': state,
      'ci-ledger.json': (await optional(join(dir, 'ci-ledger.json')))?.toString('utf8') ?? null,
      'hh-last.json': (await optional(join(dir, 'hh-last.json')))?.toString('utf8') ?? null,
    }
  }
  return preview ? await read() : await withStateLock(dir, read)
}

export function validateSnapshot(data: JsonObject): void {
  for (const name of files) {
    const raw = data[name]
    if (name !== 'state.json' && raw === null) continue
    if (typeof raw !== 'string') throw new Error('missing handoff field ' + name)
    if (name === 'ci-ledger.json') {
      parseLedger(raw, name)
      continue
    }
    const parsed = parseJson(raw, name)
    if (name === 'state.json') {
      const state = expectObject(parsed, name)
      for (const [key, value] of Object.entries(state)) {
        const problem = fieldProblem(key, value)
        if (problem) throw new Error('state.json: ' + problem)
      }
      delete state.schedule
      delete state.schedules
      data[name] = dumpsIndented(state) + '\n'
    }
  }
}

/** Caller holds the destination lock. Keep the backup even on a partial install. */
export async function install(
  dir: string,
  data: JsonObject,
  now: Date,
  report: (path: string) => void,
): Promise<void> {
  const backup = await mkdtemp(
    resolve(dir) + '.backup-' + now.toISOString().replaceAll(':', '-') + '-',
  )
  report(backup)
  for (const name of files) {
    const raw = await optional(join(dir, name))
    if (raw !== null) await writeFile(join(backup, name), raw, { mode: 0o600 })
  }
  const stage = await mkdtemp(join(dir, '.handoff-'))
  try {
    for (const name of files) {
      const raw = data[name]
      if (typeof raw === 'string') await writeFile(join(stage, name), raw, { mode: 0o600 })
    }
    for (const name of files) {
      const dest = join(dir, name)
      if (data[name] === null) await rm(dest, { force: true })
      else await rename(join(stage, name), dest)
    }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
