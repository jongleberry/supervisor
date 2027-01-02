import { resolveProvenanceFields } from '../config/provenance.js'
import { withHerdrIds } from './arg-parts.js'
import { checkValidateArgs, type PrValidateArgs } from './args.js'
import { auditDescription, auditNotes, type PrNotes } from './audit-pull.js'
import type { PrDeps } from './deps.js'
import type { AuditRuleId } from './pr-audit.js'
import { removeProvenanceSection } from './provenance-section.js'
import { renderProvenanceLines } from './provenance.js'
import { validatePr, type PrValidationResult, type ValidatorRuleId } from './validate.js'

export interface PullRequestValidation extends Omit<PrValidationResult, 'errors'>, PrNotes {
  errors: Array<{ rule: ValidatorRuleId | AuditRuleId; message: string }>
}

/**
 * Checks a title and description without writing them. With `pr`, a description that passes is also
 * audited against that pull request on GitHub.
 */
export async function validatePullRequest(
  input: PrValidateArgs,
  deps: PrDeps,
): Promise<PullRequestValidation> {
  const args = checkValidateArgs({ ...input })
  const { extraFields } = await resolveProvenanceFields(deps.env, deps.cwd, args.repository)
  const provenanceSection =
    args.provenanceSection ??
    renderProvenanceLines(withHerdrIds(args.provenance!, deps.env), extraFields)
  const body = removeProvenanceSection(args.body)
  const result = validatePr({ title: args.title, body, provenanceSection, extraFields })
  if (!result.valid || args.pr === undefined) return result
  const audit = await auditDescription(args.repository, args.pr, body, deps)
  const { provenance: kept, ...rest } = result
  return {
    ...rest,
    valid: audit.errors.length === 0,
    errors: [...result.errors, ...audit.errors],
    ...(audit.errors.length === 0 ? { provenance: kept! } : {}),
    ...auditNotes(audit),
  }
}
