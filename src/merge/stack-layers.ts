import { resolvePolicyFromConfig } from '../config/policy.js'
import { logHold, warnOnStderr } from '../policylog/store.js'
import { PULL_REF } from '../state/late-review.js'
import { StateError } from '../state/store.js'
import type { MergeContext } from './context.js'
import { trunkHold } from './stack-hold.js'

export function refuse(message: string, cause?: unknown): never {
  throw new StateError(`merge-stack: ${message}`, { cause })
}

/**
 * The stack bottom-up, the way pr-shepherd builds its own merge guard: `all` keeps merged layers
 * (its prefix lists them), `layers` are the open ones that get checked and recorded. Refused unless
 * `pr` is an open layer, the layers are one stack, and none is closed without merging.
 */
export async function openLayers(pr: string, ctx: MergeContext) {
  // pr-shepherd reads its config from the target checkout, as the per-layer check does.
  const [, owner, repo] = PULL_REF.exec(pr)!
  const { repoDir } = await resolvePolicyFromConfig(ctx.env, process.cwd(), `${owner}/${repo}`)
  const cwd = repoDir ?? process.cwd()
  const read = await ctx.shepherdStack(pr, cwd)
  const all = [...read.layers].sort((a, b) => a.position - b.position)
  const layers = all.filter((layer) => layer.state === 'OPEN')
  const [bottom] = layers
  if (bottom === undefined) refuse(`${pr} is in no open native stack`)
  const one = all.every((l) => l.stack === bottom.stack && l.stackBase === bottom.stackBase)
  const listed = layers.some((l) => `${read.repository}#${l.pr}`.toLowerCase() === pr.toLowerCase())
  if (!one || !listed) refuse(`${pr} is not one of the open layers of one native stack`)
  const off = trunkHold(bottom)
  if (off !== undefined) {
    const [ref, head] = [`${read.repository}#${bottom.pr}`, bottom.headRefOid.toLowerCase()]
    await logHold(ctx.dir, ref, head, ctx.now(), off, warnOnStderr)
    refuse(`${pr} is held, so nothing is recorded: ${off}`)
  }
  if (all.some((l) => l.state !== 'OPEN' && l.state !== 'MERGED')) {
    refuse(`${pr} has a layer closed without merging, which pr-shepherd will not merge past`)
  }
  return { repository: read.repository, layers, all, cwd }
}
