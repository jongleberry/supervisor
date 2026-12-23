import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { resolvePrAudit, resolveRouteParser } from '../config/pr-audit.js'
import { resolveProvenanceFields } from '../config/provenance.js'
import { adviseSupersession, auditPr, type PrAudit } from '../pr/pr-audit.js'
import { PrToolError } from '../pr/gh-client.js'
import { removeGhHint } from '../pr/gh-hint.js'
import { createPull, readDefaultBranch, readPull } from '../pr/github.js'
import { renderProvenanceLines } from '../pr/provenance.js'
import { removeProvenanceSection } from '../pr/provenance-section.js'
import { validatePr } from '../pr/validate.js'
import { finishPrWrite, preparePrWrite, writeDescription } from '../pr/write.js'
import type { RunProcess } from '../state/process.js'
import { withHerdrIds } from './pr-arg-parts.js'
import { parsePrCreateArgs, parsePrUpdateArgs, parsePrValidateArgs } from './pr-args.js'

export { PR_CREATE_TOOL, PR_UPDATE_TOOL, PR_VALIDATE_TOOL } from './pr-schemas.js'
export type { PrWriteResult } from '../pr/write.js'

export interface PrToolDeps {
  env: Record<string, string | undefined>
  cwd: string
  runProcess: RunProcess
}

function okResult(value: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value as Record<string, unknown>,
  }
}

function errorResult(err: unknown): CallToolResult {
  const structured =
    err instanceof PrToolError ? { code: err.code, ...err.details } : { code: 'unexpected-error' }
  return {
    content: [{ type: 'text', text: (err as Error).message }],
    structuredContent: structured,
    isError: true,
  }
}

function auditNotes(audit: PrAudit, writeWarnings: string[] = []) {
  const warnings = [...writeWarnings, ...audit.warnings]
  return {
    ...(audit.advisories.length > 0 ? { advisories: audit.advisories } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

export async function handlePrValidate(
  rawArgs: Record<string, unknown>,
  deps: PrToolDeps,
): Promise<CallToolResult> {
  try {
    const args = parsePrValidateArgs(rawArgs)
    const { extraFields } = await resolveProvenanceFields(deps.env, deps.cwd, args.repository)
    const provenanceSection =
      args.provenanceSection ??
      renderProvenanceLines(withHerdrIds(args.provenance!, deps.env), extraFields)
    const body = removeProvenanceSection(args.body)
    const result = validatePr({
      title: args.title,
      body,
      provenanceSection,
      extraFields,
    })
    if (!result.valid || args.pr === undefined) return okResult(result)
    const { route, limit } = await resolvePrAudit(deps.env, deps.cwd, args.repository)
    const audit = await auditPr(deps.runProcess, args.repository, args.pr, body, route, limit)
    const { provenance: kept, ...rest } = result
    return okResult({
      ...rest,
      valid: audit.errors.length === 0,
      errors: [...result.errors, ...audit.errors],
      ...(audit.errors.length === 0 ? { provenance: kept } : {}),
      ...auditNotes(audit),
    })
  } catch (err) {
    return errorResult(err)
  }
}

export async function handlePrCreate(
  rawArgs: Record<string, unknown>,
  deps: PrToolDeps,
): Promise<CallToolResult> {
  try {
    const args = parsePrCreateArgs(rawArgs)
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
      return okResult({
        ...written,
        ...(advisories.length > 0 ? { advisories } : {}),
      })
    } catch (err) {
      throw new PrToolError(
        'pr-partially-written',
        `PR #${pull.number} was opened at ${pull.url}, but a later step failed: ${(err as Error).message} Do not call pr_create again; finish with pr_update.`,
        { cause: err, details: { repository: args.repository, pr: pull.number, url: pull.url } },
      )
    }
  } catch (err) {
    return errorResult(err)
  }
}

export async function handlePrUpdate(
  rawArgs: Record<string, unknown>,
  deps: PrToolDeps,
): Promise<CallToolResult> {
  try {
    const args = parsePrUpdateArgs(rawArgs)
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
    const { route, limit } = await resolvePrAudit(deps.env, deps.cwd, args.repository)
    const audit = await auditPr(
      deps.runProcess,
      args.repository,
      args.pr,
      removeProvenanceSection(prepared.body),
      route,
      limit,
    )
    if (audit.errors.length > 0) {
      const details = audit.errors.map((e) => `- [${e.rule}] ${e.message}`).join('\n')
      // A client that reads only the text still sees the advisories and warnings.
      const notes = [
        ...audit.advisories.map((a) => `- advisory: ${a}`),
        ...audit.warnings.map((w) => `- warning: ${w}`),
      ]
      throw new PrToolError(
        'validation-failed',
        `PR validation failed:\n${[details, ...notes].join('\n')}`,
        { details: auditNotes(audit) },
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
    return okResult({ ...written, ...auditNotes(audit, written.warnings) })
  } catch (err) {
    return errorResult(err)
  }
}
