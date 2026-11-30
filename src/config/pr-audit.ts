import { routeParser, type RouteParser } from '../pr/routes.js'
import { ConfigError, loadConfig } from './load.js'
import { findMatchingScope } from './provenance.js'

export interface PrAuditSettings {
  route: RouteParser
  /** Undefined means the audit's built-in default applies. */
  limit?: number
}

/**
 * The audit settings for `repository` from the matching scope's `prAudit`
 * (`$SUPERVISOR_CONFIG`, else `.supervisor.json` in `cwd`): `routePatterns` builds the route
 * parser and `remainingIssueLimit` the completion limit. Without a configuration file or
 * settings the App Router layout and the default limit apply; a file that exists but is
 * invalid still throws.
 */
export async function resolvePrAudit(
  env: Record<string, string | undefined>,
  cwd: string,
  repository: string,
): Promise<PrAuditSettings> {
  try {
    const { config } = await loadConfig(env, cwd)
    const audit = findMatchingScope(config.scopes, repository)?.prAudit
    return {
      route: routeParser(audit?.routePatterns),
      ...(audit?.remainingIssueLimit !== undefined ? { limit: audit.remainingIssueLimit } : {}),
    }
  } catch (error) {
    if (
      error instanceof ConfigError &&
      (error.cause as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    ) {
      return { route: routeParser(undefined) }
    }
    throw error
  }
}

/** The route parser of `resolvePrAudit`, for the create-time advisory. */
export async function resolveRouteParser(
  env: Record<string, string | undefined>,
  cwd: string,
  repository: string,
): Promise<RouteParser> {
  return (await resolvePrAudit(env, cwd, repository)).route
}
