import { hostname } from 'node:os'
import { PrToolError } from '../pr/gh-client.js'
import type { ProvenanceInput } from '../pr/provenance.js'
import {
  MACHINE,
  PANE,
  WORKSPACE,
  collectSessionIds,
  idProblem,
  type SessionIds,
} from '../pr/session-ids.js'
import { isObject } from '../state/json.js'

export function invalid(message: string): PrToolError {
  return new PrToolError('invalid-argument', message)
}

export function requireSingleLine(value: unknown, name: string): string {
  if (typeof value !== 'string') throw invalid(`${name} must be a string.`)
  if (/[\r\n]/.test(value)) throw invalid(`${name} must be a single line.`)
  return value
}

export function parseFieldsArg(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw)) throw invalid('provenance.fields must be an object.')
  const fields: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (/[\r\n]/.test(key)) throw invalid('provenance.fields keys must be single-line.')
    fields[key] = requireSingleLine(value, `provenance.fields.${key}`)
  }
  return fields
}

export function parseIdsArg(raw: unknown): SessionIds | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw)) throw invalid('provenance.ids must be an object of id kinds.')
  const ids: SessionIds = {}
  for (const [kind, value] of Object.entries(raw)) {
    const text = requireSingleLine(value, `provenance.ids.${kind}`)
    const problem = idProblem(kind, text)
    if (problem !== undefined) throw invalid(`provenance.ids: ${problem}.`)
    ids[kind] = text
  }
  return ids
}

/**
 * `provenance` with the herdr pane, workspace and machine of this MCP server's own environment
 * added when the agent passed no pane: they do not change for a session, unlike the harness ids,
 * which a /clear or resume changes and which the agent therefore passes from its shell
 * (`supervisor session-ids`). Anything the agent passed wins.
 */
export function withHerdrIds(
  provenance: ProvenanceInput,
  env: Record<string, string | undefined>,
): ProvenanceInput {
  if (provenance.ids?.[PANE] !== undefined) return provenance
  const own = collectSessionIds(env, hostname())
  const place: SessionIds = {}
  for (const kind of [PANE, WORKSPACE, MACHINE]) {
    if (own[kind] !== undefined) place[kind] = own[kind]
  }
  return { ...provenance, ids: { ...place, ...provenance.ids } }
}
