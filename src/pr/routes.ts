/**
 * Maps a deleted or renamed-from path to a route path, or undefined when it is no route. With
 * `keepDynamic`, dynamic segments such as `[id]` stay, so two routes can be told apart.
 */
export type RouteParser = (path: string, keepDynamic?: boolean) => string | undefined

function routeOf(captured: string | undefined, keepDynamic = false): string | undefined {
  const segments = (captured ?? '')
    .split('/')
    .filter((s) => s !== '' && !/^\(.*\)$/.test(s) && (keepDynamic || !/^\[.*\]$/.test(s)))
  return segments.length === 0 ? undefined : `/${segments.join('/')}`
}

/** App Router layout: `app/<segments>/page.tsx` or `route.ts`, minus groups and dynamic parts. */
export const appRouterRoute: RouteParser = (path, keepDynamic) => {
  const m = /(?:^|\/)app\/(?:(.*)\/)?(?:page|route)\.(?:tsx?|jsx?|mdx)$/.exec(path)
  return m ? routeOf(m[1], keepDynamic) : undefined
}

/**
 * True when two routes from `keepDynamic` parsing match once each dynamic segment is reduced to
 * a placeholder: `[id]` and `[slug]` are one route, `[...x]` and `[[...x]]` are other routes.
 */
export function sameRoute(a: string | undefined, b: string | undefined): boolean {
  const shape = (route: string | undefined) =>
    route?.replace(/\[\[\.\.\.[^\]]*\]\]|\[\.\.\.[^\]]*\]|\[[^\]]*\]/g, (m) =>
      m.startsWith('[[') ? '[[...*]]' : m.startsWith('[...') ? '[...*]' : '[*]',
    )
  return shape(a) === shape(b)
}

function compile(pattern: string): RegExp {
  const source = pattern
    .split(/(\{route\}\/?|\*)/)
    .map((part) => {
      if (part === '{route}/') return '(?:(.+?)/)?'
      if (part === '{route}') return '(.+?)'
      if (part === '*') return '[^/]*'
      return part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('')
  return new RegExp(`(?:^|/)${source}$`)
}

/**
 * Builds a route parser from path patterns, for repositories whose routes are not App Router
 * pages. `{route}` marks the route path, `*` matches within one path segment, and the rest is
 * literal: `src/routes/{route}/+page.svelte`. Groups and dynamic segments are dropped, as for
 * App Router. With no patterns the App Router layout applies.
 */
export function routeParser(patterns: readonly string[] | undefined): RouteParser {
  if (patterns === undefined || patterns.length === 0) return appRouterRoute
  const matchers = patterns.map(compile)
  return (path, keepDynamic) => {
    for (const matcher of matchers) {
      const m = matcher.exec(path)
      if (m) return routeOf(m[1], keepDynamic)
    }
    return undefined
  }
}
