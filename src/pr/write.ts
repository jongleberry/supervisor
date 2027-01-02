import { PrToolError } from './gh-client.js'
import { readPull, updatePull, type PullDetails, type PullRef } from './github.js'
import { PROVENANCE_END_MARKER, renderProvenanceLines, type ProvenanceInput } from './provenance.js'
import { sanitizeProvenanceInput } from './provenance-sanitize.js'
import { applyProvenanceSection, removeProvenanceSection } from './provenance-section.js'
import { stripCredentials } from '../lib/redact.js'
import { applyIssueTaxonomy, readIssueTaxonomy } from './taxonomy.js'
import { extractClosingIssue } from './body-text.js'
import { validatePr } from './validate.js'
import type { RunProcess } from '../lib/process.js'

export interface PrWriteResult {
  repository: string
  pr: number
  url: string
  /** The provenance section as written in the description. */
  provenance: string
  redacted: boolean
  warnings: string[]
  inherited: {
    issue: number | null
    milestone: { number: number; title: string } | null
    projects: Array<{ id: string; title: string }>
  }
}

export interface PreparedPrWrite {
  title: string
  /** The description to write, with the provenance section in it. */
  body: string
  provenance: string
  redacted: boolean
  linkedIssue: number | undefined
  taxonomy: Awaited<ReturnType<typeof readIssueTaxonomy>>
}

export async function preparePrWrite(
  params: {
    repository: string
    title: string
    body: string
    issue?: number
    provenance: ProvenanceInput
    extraFields: readonly string[]
  },
  runProcess: RunProcess,
): Promise<PreparedPrWrite> {
  const cleanTitle = stripCredentials(params.title)
  const cleanBody = stripCredentials(params.body)
  const cleanProv = sanitizeProvenanceInput(params.provenance)
  const redacted = cleanTitle.redacted || cleanBody.redacted || cleanProv.redacted
  const lines = renderProvenanceLines(cleanProv.input, params.extraFields)
  // Supervisor renders the section: a complete copy in the caller's body is replaced where it
  // stands (validation sees the body without it), and a stray marker left behind fails validation.
  const callerBody = removeProvenanceSection(cleanBody.text)
  const validation = validatePr({
    title: cleanTitle.text,
    body: callerBody,
    provenanceSection: lines,
    extraFields: params.extraFields,
  })
  if (!validation.valid) {
    const details = validation.errors.map((e) => `- [${e.rule}] ${e.message}`).join('\n')
    throw new PrToolError('validation-failed', `PR validation failed:\n${details}`)
  }
  const linkedIssue = params.issue ?? extractClosingIssue(callerBody, params.repository)
  const taxonomy =
    linkedIssue !== undefined
      ? await readIssueTaxonomy(runProcess, params.repository, linkedIssue)
      : { milestone: null, projects: [], warnings: [] }
  const provenance = `${lines}\n${PROVENANCE_END_MARKER}`
  return {
    title: cleanTitle.text,
    body: applyProvenanceSection(cleanBody.text, provenance),
    provenance,
    redacted,
    linkedIssue,
    taxonomy,
  }
}

export async function finishPrWrite(
  repository: string,
  pull: PullRef,
  prepared: PreparedPrWrite,
  runProcess: RunProcess,
): Promise<PrWriteResult> {
  await applyIssueTaxonomy(runProcess, repository, pull.number, pull.nodeId, prepared.taxonomy)
  return {
    repository,
    pr: pull.number,
    url: pull.url,
    provenance: prepared.provenance,
    redacted: prepared.redacted,
    warnings: prepared.taxonomy.warnings,
    inherited: {
      issue: prepared.linkedIssue ?? null,
      milestone: prepared.taxonomy.milestone,
      projects: prepared.taxonomy.projects,
    },
  }
}

/**
 * Writes the prepared description of pull request `pr`, returning the pull request. With nothing
 * to change it writes nothing. When `bodyRead` is true the body was read from GitHub rather than
 * supplied, so the PATCH would overwrite whatever is saved now: re-read right before it and fail
 * on a difference. GitHub REST has no conditional PATCH, so the window left is the gap between
 * that re-read and the PATCH.
 */
export async function writeDescription(
  run: RunProcess,
  repository: string,
  pr: number,
  title: string | undefined,
  prepared: PreparedPrWrite,
  existing: PullDetails | undefined,
  bodyRead: boolean,
): Promise<PullRef> {
  if (existing !== undefined && title === undefined && prepared.body === existing.body) {
    return existing
  }
  if (bodyRead && (await readPull(run, repository, pr)).body !== existing!.body) {
    throw new PrToolError(
      'conflict',
      `The description of ${repository}#${pr} changed since it was read; retry.`,
    )
  }
  return await updatePull(run, repository, pr, {
    ...(title !== undefined ? { title } : {}),
    body: prepared.body,
  })
}
