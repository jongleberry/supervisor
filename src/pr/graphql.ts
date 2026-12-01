import { isObject, type JsonObject } from '../state/json.js'
import type { RunProcess } from '../state/process.js'
import { ghJson, PrToolError } from './gh-client.js'

export function badResponse(message: string): never {
  throw new PrToolError('gh-invalid-response', `gh api graphql ${message}`)
}

export function parseAuthorLogin(raw: unknown, label: string): string | null {
  if (raw === null) return null
  if (!isObject(raw) || typeof raw.login !== 'string' || raw.login === '') {
    badResponse(`returned unexpected ${label} author`)
  }
  return raw.login.toLowerCase()
}

export async function runGraphql(
  run: RunProcess,
  query: string,
  owner: string,
  repo: string,
  extra: string[],
): Promise<JsonObject> {
  const args = [
    'api',
    'graphql',
    '-f',
    `query=${query}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `repo=${repo}`,
    ...extra,
  ]
  const raw = await ghJson(run, args, 'api graphql')
  if (!isObject(raw)) badResponse('returned an unexpected response')
  if (Array.isArray(raw.errors) && raw.errors.length > 0) {
    const first = raw.errors[0]
    const msg =
      isObject(first) && typeof first.message === 'string' && first.message.trim() !== ''
        ? first.message
        : 'GraphQL request returned errors'
    throw new PrToolError('gh-failed', msg)
  }
  if (!isObject(raw.data)) badResponse('returned no data')
  return raw.data
}

export function parsePageInfo(
  raw: unknown,
  label: string,
  prev: string | undefined,
): string | undefined {
  if (!isObject(raw) || typeof raw.hasNextPage !== 'boolean') {
    badResponse(`returned unexpected ${label} pageInfo`)
  }
  if (!raw.hasNextPage) return undefined
  if (typeof raw.endCursor !== 'string' || raw.endCursor === '' || raw.endCursor === prev) {
    badResponse(`returned invalid ${label} endCursor`)
  }
  return raw.endCursor
}
