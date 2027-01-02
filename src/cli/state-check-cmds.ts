import { parseArgs } from 'node:util'
import { FLAG, TEXT, TEXTS, UsageError } from '../state/context.js'
import { checkLateReview, LateReviewError, lateReviewLine } from '../state/late-review.js'
import { updateCheckScript } from '../state/update-check.js'
import type { StateContext } from './state-context.js'

/** Print one line per merged pull request; exit 1 when any of them could not be checked. */
export async function runLateReview(args: string[], ctx: StateContext): Promise<number> {
  const { positionals } = parseArgs({ args, options: {}, allowPositionals: true })
  if (positionals.length === 0) {
    throw new UsageError('late-review needs at least one owner/repo#N')
  }
  let failed = false
  for (const ref of positionals) {
    try {
      ctx.write(`${lateReviewLine(await checkLateReview(ctx.run, ref))}\n`)
    } catch (error) {
      if (!(error instanceof LateReviewError)) {
        throw error
      }
      failed = true
      ctx.write(`${ref} error: ${error.message}\n`)
    }
  }
  return failed ? 1 : 0
}

export async function runUpdateCheckScript(args: string[], ctx: StateContext): Promise<void> {
  const { values } = parseArgs({ args, options: { repo: TEXTS, owner: TEXT, dry: FLAG } })
  if (values.repo === undefined) {
    throw new UsageError('--repo is required')
  }
  const owner = values.owner ?? (ctx.owners.length === 1 ? ctx.owners[0] : undefined)
  if (owner === undefined) {
    throw new UsageError('--owner is required when the config has more than one owner')
  }
  ctx.write(updateCheckScript(owner, values.repo, values.dry === true))
}
