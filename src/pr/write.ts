import { PrToolError } from './gh-client.js'
import type { PullRef } from './github.js'
import {
  PROVENANCE_END_MARKER,
  renderProvenanceLines,
  sanitizeProvenanceInput,
  type ProvenanceInput,
} from './provenance.js'
import { applyProvenanceSection, removeProvenanceSection } from './provenance-section.js'
import { stripCredentials } from './redact.js'
import { applyIssueTaxonomy, readIssueTaxonomy, type IssueTaxonomy } from './taxonomy.js'
import { extractClosingIssue } from './body-text.js'
import { validatePr } from './validate.js'
import type { RunProcess } from '../state/process.js'

export interface PrWriteResult {
  repository: string
  pr: number
  url: string
  /** The provenance section as written in the description. */
  provenance: string
  redacted: boolean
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
  taxonomy: IssueTaxonomy
}

export async function preparePrWrite(
  params: {
    repository: string
    title: string
    body: string
    /** True when `body` is the pull request's current description, which holds the section already. */
    bodyHasSection?: boolean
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
  const callerBody =
    params.bodyHasSection === true ? removeProvenanceSection(cleanBody.text) : cleanBody.text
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
  const taxonomy: IssueTaxonomy =
    linkedIssue !== undefined
      ? await readIssueTaxonomy(runProcess, params.repository, linkedIssue)
      : { milestone: null, projects: [] }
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
    inherited: {
      issue: prepared.linkedIssue ?? null,
      milestone: prepared.taxonomy.milestone,
      projects: prepared.taxonomy.projects,
    },
  }
}
