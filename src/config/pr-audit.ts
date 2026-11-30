import { routeParser, type RouteParser } from '../pr/routes.js'
import { ConfigError, loadConfig } from './load.js'
import { findMatchingScope } from './provenance.js'

/**
 * The route parser for `repository` from the matching scope's `prAudit.routePatterns`
 * (`$SUPERVISOR_CONFIG`, else `.supervisor.json` in `cwd`). Without a configuration file or
 * patterns the App Router layout applies; a file that exists but is invalid still throws.
 */
export async function resolveRouteParser(
  env: Record<string, string | undefined>,
  cwd: string,
  repository: string,
): Promise<RouteParser> {
  try {
    const { config } = await loadConfig(env, cwd)
    const scope = findMatchingScope(config.scopes, repository)
    return routeParser(scope?.prAudit?.routePatterns)
  } catch (error) {
    if (
      error instanceof ConfigError &&
      (error.cause as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    ) {
      return routeParser(undefined)
    }
    throw error
  }
}
