import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import type { Json } from '../lib/json.js'
import { FLAG, need, TEXT, TEXTS, UsageError } from '../state/context.js'
import { recordReviewedComments } from '../state/reviewed-comments.js'
import { annotateRoute, recordRoute } from '../state/routes.js'
import { expectObject, parseJson } from '../state/store.js'
import { finishUpdateChecks } from '../state/update-checks.js'
import { advanceWaitCursor } from '../state/wait-result.js'
import { acknowledgeWatch, addWatch, listWatches, removeWatch } from '../state/watches.js'
import type { StateContext } from './state-context.js'

export async function runAdvance(args: string[], ctx: StateContext): Promise<void> {
  if (args.length > 0) {
    throw new UsageError('advance-hh takes no options: the wait covers every owner')
  }
  ctx.print(await advanceWaitCursor(ctx.dir))
}

export async function runRoute(args: string[], ctx: StateContext): Promise<void> {
  const options = { what: TEXT, to: TEXT, evidence: TEXT, issue: TEXT, note: TEXT }
  const { values } = parseArgs({ args, options })
  const route = { ...values, what: need(values.what, 'what'), to: need(values.to, 'to') }
  ctx.print(await recordRoute(ctx.dir, route, ctx.now))
}

export async function runAnnotateRoute(args: string[], ctx: StateContext): Promise<void> {
  const options = { match: TEXT, note: TEXT, issue: TEXT, done: FLAG, exact: FLAG, all: FLAG }
  const { values } = parseArgs({ args, options })
  const match = need(values.match, 'match')
  const note = values.done ? values.note : need(values.note, 'note')
  const hits = await annotateRoute(ctx.dir, { ...values, match, note }, ctx.now)
  ctx.print(values.all ? hits : hits[0]!)
}

export async function runReviewed(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { file: TEXT, 'prune-before': TEXT } })
  const { file, 'prune-before': pruneBefore } = values
  if (file === undefined && pruneBefore === undefined) {
    throw new UsageError('reviewed: give --file, --prune-before, or both')
  }
  const added =
    file === undefined
      ? undefined
      : expectObject(parseJson(await readFile(file, 'utf8'), file), 'reviewed --file')
  ctx.print(await recordReviewedComments(ctx.dir, { added, pruneBefore }, ctx.now))
}

/** Add, list, acknowledge, or remove a merge watch; every action prints the watches. */
export async function runWatch(args: string[], ctx: StateContext): Promise<void> {
  const options = { id: TEXT, pr: TEXTS, notify: TEXT, note: TEXT }
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true })
  const change = async (): Promise<Json[]> => {
    switch (positionals.length === 1 ? positionals[0] : undefined) {
      case 'add': {
        const { id = '', notify = '', pr: prs = [], note } = values
        return await addWatch(ctx.dir, { id, notify, prs, note }, ctx.now, ctx.run)
      }
      case 'list':
        return await listWatches(ctx.dir)
      case 'ack':
        return await acknowledgeWatch(ctx.dir, need(values.id, 'id'), ctx.now)
      case 'remove':
        return await removeWatch(ctx.dir, need(values.id, 'id'))
      default:
        throw new UsageError('watch needs one action: add, list, ack, remove')
    }
  }
  ctx.print(await change())
}

export async function runUpdateCheckDone(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { repo: TEXTS, through: TEXT } })
  if (values.repo === undefined) {
    throw new UsageError('--repo is required')
  }
  ctx.print(await finishUpdateChecks(ctx.dir, values.repo, values.through))
}
