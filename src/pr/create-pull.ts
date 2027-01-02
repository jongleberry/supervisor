import { resolveProvenanceFields } from '../config/provenance.js'
import { withHerdrIds } from './arg-parts.js'
import { checkCreateArgs, type PrCreateArgs } from './args.js'
import { resolveRouteParser } from './audit-settings.js'
import type { PrDeps } from './deps.js'
import { PrToolError } from './gh-client.js'
import { createPull, readDefaultBranch } from './github.js'
import { adviseSupersession } from './pr-audit.js'
import { finishPrWrite, preparePrWrite, type PrWriteResult } from './write.js'

export type PullRequestCreated = PrWriteResult & { advisories?: string[] }

/**
 * Opens a pull request with its provenance section, and copies the issue's milestone and projects.
 * `pr-partially-written` means that it was opened and a later step failed: update it then, never
 * create it again.
 */
export async function createPullRequest(
  input: PrCreateArgs,
  deps: PrDeps,
): Promise<PullRequestCreated> {
  const args = checkCreateArgs({ ...input })
  const { extraFields } = await resolveProvenanceFields(deps.env, deps.cwd, args.repository)
  const prepared = await preparePrWrite(
    {
      repository: args.repository,
      title: args.title,
      body: args.body,
      ...(args.issue !== undefined ? { issue: args.issue } : {}),
      provenance: withHerdrIds(args.provenance, deps.env),
      extraFields,
    },
    deps.runProcess,
  )
  const base = args.base ?? (await readDefaultBranch(deps.runProcess, args.repository))
  const pull = await createPull(deps.runProcess, args.repository, {
    title: prepared.title,
    body: prepared.body,
    head: args.head,
    base,
    draft: args.draft,
  })
  try {
    const written = await finishPrWrite(args.repository, pull, prepared, deps.runProcess)
    // The advisory is best effort: the PR is written, so a failed setup is only a warning.
    let advisories: string[] = []
    try {
      advisories = await adviseSupersession(
        deps.runProcess,
        args.repository,
        base,
        args.head,
        deps.cwd,
        await resolveRouteParser(deps.env, deps.cwd, args.repository),
      )
    } catch (err) {
      written.warnings.push(`The supersession advisory was skipped: ${(err as Error).message}`)
    }
    return { ...written, ...(advisories.length > 0 ? { advisories } : {}) }
  } catch (err) {
    throw new PrToolError(
      'pr-partially-written',
      `PR #${pull.number} was opened at ${pull.url}, but a later step failed: ${(err as Error).message} Do not call pr_create again; finish with pr_update.`,
      { cause: err, details: { repository: args.repository, pr: pull.number, url: pull.url } },
    )
  }
}
