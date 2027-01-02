import { resolveProvenanceFields } from '../config/provenance.js'
import { withHerdrIds } from './arg-parts.js'
import { checkUpdateArgs, type PrUpdateArgs } from './args.js'
import { auditDescription, auditNotes } from './audit-pull.js'
import type { PrDeps } from './deps.js'
import { PrToolError } from './gh-client.js'
import { removeGhHint } from './gh-hint.js'
import { readPull } from './github.js'
import { finishPrWrite, preparePrWrite, writeDescription, type PrWriteResult } from './write.js'

export type PullRequestUpdated = PrWriteResult & { advisories?: string[] }

/**
 * Rewrites the title, description or provenance section of a pull request, and keeps each of the
 * first two that is left out. It writes nothing when the description fails the audit.
 */
export async function updatePullRequest(
  input: PrUpdateArgs,
  deps: PrDeps,
): Promise<PullRequestUpdated> {
  const args = checkUpdateArgs({ ...input })
  const { extraFields } = await resolveProvenanceFields(deps.env, deps.cwd, args.repository)
  const existing =
    args.title === undefined || args.body === undefined
      ? await readPull(deps.runProcess, args.repository, args.pr)
      : undefined
  const prepared = await preparePrWrite(
    {
      repository: args.repository,
      title: args.title ?? existing!.title,
      // The caller did not send a body read from GitHub, so a hint in it is removed, not rejected.
      body: args.body ?? removeGhHint(existing!.body),
      ...(args.issue !== undefined ? { issue: args.issue } : {}),
      provenance: withHerdrIds(args.provenance, deps.env),
      extraFields,
    },
    deps.runProcess,
  )
  const audit = await auditDescription(args.repository, args.pr, prepared.body, deps)
  if (audit.errors.length > 0) {
    const details = audit.errors.map((e) => `- [${e.rule}] ${e.message}`)
    // A client that reads only the text still sees the advisories and warnings.
    const notes = [
      ...audit.advisories.map((a) => `- advisory: ${a}`),
      ...audit.warnings.map((w) => `- warning: ${w}`),
    ]
    throw new PrToolError(
      'validation-failed',
      `PR validation failed:\n${[...details, ...notes].join('\n')}`,
      { details: { ...auditNotes(audit) } },
    )
  }
  const pull = await writeDescription(
    deps.runProcess,
    args.repository,
    args.pr,
    args.title === undefined ? undefined : prepared.title,
    prepared,
    existing,
    args.body === undefined,
  )
  const written = await finishPrWrite(args.repository, pull, prepared, deps.runProcess)
  return { ...written, ...auditNotes(audit, written.warnings) }
}
