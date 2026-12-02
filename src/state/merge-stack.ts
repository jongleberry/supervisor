import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { need, TEXT, UsageError, type StateContext } from './context.js'
import { dumps, type JsonObject } from './json.js'
import { PULL_REF } from './late-review.js'
import { approvedReviews, trustedReviewer } from './merge-stack-review.js'
import { checkedForRecord } from './merge-check.js'
import { refuseOutsideEnforce } from './merge-scope.js'
import { refuseWhenStopped } from './stop.js'
import { arrayField, loadState, saveState, StateError, withStateLock } from './store.js'

/** One layer of a native stack, as pr-shepherd reads it from the forge. */
export interface StackLayer {
  pr: number
  state: string
  /** 1 is the layer on the trunk. */
  position: number
  headRefName: string
  headRefOid: string
  baseRefName: string
  /** The stack's number and its trunk. */
  stack: number
  stackBase: string
}

/** Reads the layers of the stack of `owner/repo#N`, with `cwd` a checkout of that repository. */
export type ShepherdStack = (
  pull: string,
  cwd: string,
) => Promise<{ repository: string; layers: StackLayer[] }>

const command = 'supervisor state merge-stack'

function refuse(message: string, cause?: unknown): never {
  throw new StateError(`merge-stack: ${message}`, { cause })
}

/**
 * The stack bottom-up, the way pr-shepherd builds its own merge guard: `all` keeps merged layers
 * (its prefix lists them), `layers` are the open ones that get checked and recorded. Refused unless
 * `pr` is an open layer, the layers are one stack, and none is closed without merging.
 */
async function openLayers(pr: string, ctx: StateContext) {
  const read = await ctx.shepherdStack(pr, process.cwd())
  const all = [...read.layers].sort((a, b) => a.position - b.position)
  const layers = all.filter((layer) => layer.state === 'OPEN')
  const [bottom] = layers
  if (bottom === undefined) {
    refuse(`${pr} is in no open native stack`)
  }
  const one = all.every((l) => l.stack === bottom.stack && l.stackBase === bottom.stackBase)
  const listed = layers.some((l) => `${read.repository}#${l.pr}`.toLowerCase() === pr.toLowerCase())
  if (!one || !listed) {
    refuse(`${pr} is not one of the open layers of one native stack`)
  }
  if (all.some((l) => l.state !== 'OPEN' && l.state !== 'MERGED')) {
    refuse(`${pr} has a layer closed without merging, which pr-shepherd will not merge past`)
  }
  return { repository: read.repository, layers, all }
}

/** The layers' identity, to tell whether the stack changed between two reads. */
function shape(layers: StackLayer[]): string {
  return dumps(
    layers.map((l) => [
      l.pr,
      l.state,
      l.headRefOid.toLowerCase(),
      l.headRefName,
      l.baseRefName,
      l.stack,
      l.stackBase,
    ]),
  )
}

/** `<dir>/<N>.json` holds the classifier results of layer N, when the directory has one. */
async function classifierFile(dir: string | undefined, pr: number): Promise<string | undefined> {
  if (dir === undefined) {
    return undefined
  }
  const path = join(dir, `${pr}.json`)
  return await access(path).then(
    () => path,
    () => undefined,
  )
}

function quote(arg: string): string {
  return /^[\w./:#=@-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`
}

/** The `pr-shepherd apply merge` that lands the stack only while every layer is at its recorded head. */
function mergeCommand(repository: string, all: StackLayer[]): string[] {
  const top = all.at(-1)!
  const guard = {
    number: top.stack,
    baseRefName: top.stackBase,
    prefix: all.map((l) => ({
      pr: l.pr,
      headRefName: l.headRefName,
      headRefOid: l.headRefOid.toLowerCase(),
      baseRefName: l.baseRefName,
    })),
  }
  const target = `${repository}#${top.pr}`
  const sha = top.headRefOid.toLowerCase()
  return [
    'pr-shepherd',
    'apply',
    'merge',
    target,
    '--require-sha',
    sha,
    '--merge-action',
    'default',
  ].concat(['--expected-stack', JSON.stringify(guard), '--transport', 'rest'])
}

/**
 * Record every open layer of one native stack, each at its live head, once the trusted reviewer has
 * approved every layer's head, with the check `merge-record` runs, then print the one `pr-shepherd apply merge` that lands the stack only while every layer is
 * still at the head that was recorded. The attended session runs that command; this one merges
 * nothing. No record is written unless every layer passes and the stack is unchanged.
 */
export async function mergeStack(args: string[], ctx: StateContext): Promise<number> {
  await refuseWhenStopped(ctx.dir, command)
  const flags = ['pr', 'always-human'] as const
  const options = {
    ...Object.fromEntries(flags.map((flag) => [flag, TEXT])),
    classifiers: TEXT,
    reviewer: TEXT,
  }
  const { values } = parseArgs({ args, options }) as { values: Record<string, string | undefined> }
  const [pr, alwaysHuman] = flags.map((flag) => {
    const value = need(values[flag], flag).trim()
    if (value === '') {
      throw new UsageError(`--${flag} must not be empty`)
    }
    return value
  }) as [string, string]
  const ref = PULL_REF.exec(pr)
  if (!ref) {
    refuse(`--pr '${pr}' must look like owner/repo#N`)
  }
  refuseOutsideEnforce(ctx.loaded, `${ref[1]}/${ref[2]}`, 'merge-stack')
  const { repository, layers, all } = await openLayers(pr, ctx)
  const reviewer = await trustedReviewer(values.reviewer?.trim(), ctx)
  const reviews = await approvedReviews(repository, layers, reviewer, ctx)
  const records: JsonObject[] = []
  for (const layer of layers) {
    const ref = `${repository}#${layer.pr}`
    const head = layer.headRefOid.toLowerCase()
    const file = await classifierFile(values.classifiers, layer.pr)
    try {
      const { rules, classifiers, clearedHits, seats, readiness } = await checkedForRecord(
        ref,
        head,
        file,
        ctx,
        reviewer,
      )
      const at = ctx.now()
      const review = reviews.get(layer.pr)!
      records.push({
        pr: ref,
        head,
        at,
        rules,
        classifiers,
        clearedHits,
        seats,
        readiness,
        review,
        alwaysHuman,
      })
    } catch (error) {
      refuse(`${ref} is refused, so no layer is recorded: ${(error as Error).message}`, error)
    }
  }
  // A review dismissed since the first read must not be recorded: read the approvals again.
  await approvedReviews(repository, layers, reviewer, ctx)
  // Last await before persisting: the stack must still be the one whose approvals were just read.
  if (shape((await openLayers(pr, ctx)).all) !== shape(all)) {
    refuse(
      'the stack changed (a layer added, removed or pushed) during the check; nothing recorded',
    )
  }
  await withStateLock(ctx.dir, async () => {
    await refuseWhenStopped(ctx.dir, command)
    const state = await loadState(ctx.dir)
    arrayField(state, 'mergeRecords').push(...records)
    await saveState(ctx.dir, state)
  })
  const merge = mergeCommand(repository, all)
  ctx.print({ stack: layers.at(-1)!.stack, records, merge, command: merge.map(quote).join(' ') })
  return 0
}
