import type { ProvenanceInput } from './provenance.js'
import { stripCredentials } from '../lib/redact.js'

export function sanitizeProvenanceInput(input: ProvenanceInput): {
  input: ProvenanceInput
  redacted: boolean
} {
  let redacted = false
  const clean = (value: string): string => {
    const res = stripCredentials(value)
    if (res.redacted) redacted = true
    return res.text
  }
  const cleanAll = (record: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [key, clean(value)]))
  return {
    input: {
      harness: clean(input.harness),
      version: clean(input.version),
      models: input.models.map(clean),
      session: clean(input.session),
      role: clean(input.role),
      ...(input.ids !== undefined ? { ids: cleanAll(input.ids) } : {}),
      ...(input.fields !== undefined ? { fields: cleanAll(input.fields) } : {}),
    },
    redacted,
  }
}
