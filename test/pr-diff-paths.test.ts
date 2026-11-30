import { describe, expect, it } from 'vitest'
import { markerPath, parseDiffHeader, unquotePath } from '../src/pr/diff-paths.js'
import { parseDiffSurfaces } from '../src/pr/diff-surfaces.js'
import { appRouterRoute, routeParser } from '../src/pr/routes.js'

describe('unquotePath', () => {
  it('decodes escapes and octal UTF-8 bytes, and leaves unquoted text alone', () => {
    expect(unquotePath('plain.ts')).toBe('plain.ts')
    expect(unquotePath(String.raw`"caf\303\251.ts"`)).toBe('café.ts')
    expect(unquotePath(String.raw`"a\tb\nc\\d\"e\q.ts"`)).toBe('a\tb\nc\\d"eq.ts')
    expect(unquotePath('"émoji 😀.ts"')).toBe('émoji 😀.ts')
    expect(unquotePath('"end\\')).toBe('"end\\')
    expect(unquotePath(String.raw`"x\"`)).toBe('x\0')
  })
})

describe('parseDiffHeader', () => {
  it('reads plain, quoted and mixed headers', () => {
    expect(parseDiffHeader('a/src/a b.ts b/src/a b.ts')).toEqual({
      before: 'src/a b.ts',
      after: 'src/a b.ts',
    })
    expect(parseDiffHeader(String.raw`"a/caf\303\251.ts" "b/caf\303\251.ts"`)).toEqual({
      before: 'café.ts',
      after: 'café.ts',
    })
    expect(parseDiffHeader(String.raw`"a/caf\303\251.ts" b/plain.ts`)).toEqual({
      before: 'café.ts',
      after: 'plain.ts',
    })
    expect(parseDiffHeader(String.raw`a/plain.ts "b/caf\303\251.ts"`)).toEqual({
      before: 'plain.ts',
      after: 'café.ts',
    })
  })

  it('rejects a header without a/ and b/ sides', () => {
    expect(parseDiffHeader('x')).toBeUndefined()
    expect(parseDiffHeader('"x/a.ts" "y/a.ts"')).toBeUndefined()
  })
})

describe('markerPath', () => {
  it('reads ---/+++ lines, quoted or not, and treats /dev/null as absent', () => {
    const meta = [String.raw`--- "a/caf\303\251.ts"`, '+++ b/dir/new name.ts\t']
    expect(markerPath(meta, '--- ')).toBe('café.ts')
    expect(markerPath(meta, '+++ ')).toBe('dir/new name.ts')
    expect(markerPath(['--- /dev/null'], '--- ')).toBeUndefined()
    expect(markerPath([], '--- ')).toBeUndefined()
  })
})

describe('quoted diff blocks', () => {
  it('reads a deleted, renamed and edited file named with non-ASCII bytes', () => {
    const diff = [
      String.raw`diff --git "a/app/caf\303\251/page.tsx" "b/app/caf\303\251/page.tsx"`,
      'deleted file mode 100644',
      String.raw`diff --git "a/app/old/route.ts" "b/app/n\303\266w/route.ts"`,
      'similarity index 90%',
      String.raw`rename from "app/old/route.ts"`,
      String.raw`rename to "app/n\303\266w/route.ts"`,
      String.raw`diff --git "a/pk\303\251/package.json" "b/pk\303\251/package.json"`,
      String.raw`--- "a/pk\303\251/package.json"`,
      String.raw`+++ "b/pk\303\251/package.json"`,
      '@@ -1 +1 @@',
      String.raw`diff --git "a/src/\303\251.ts" "b/src/\303\251.ts"`,
      String.raw`--- "a/src/\303\251.ts"`,
      String.raw`+++ "b/src/\303\251.ts"`,
      '@@ -1,2 +1,1 @@',
      '-export function gone() {}',
      '',
    ].join('\n')
    const surfaces = parseDiffSurfaces(diff)
    expect(surfaces.files).toEqual(['"app/café/page.tsx"'])
    expect(surfaces.routes).toEqual(['/café', '/old'])
    expect(surfaces.packageJsons).toEqual([
      { before: 'pké/package.json', after: 'pké/package.json' },
    ])
    expect(surfaces.exports).toEqual(['gone'])
    expect(surfaces.warnings).toEqual([])
  })

  it('falls back to ---/+++ lines and warns when no path can be read', () => {
    const diff = [
      'diff --git garbled header',
      '--- a/lib/old.ts',
      '+++ /dev/null',
      'deleted file mode 100644',
      'diff --git garbled again',
      'deleted file mode 100644',
      'diff --git garbled added',
      '--- /dev/null',
      '+++ b/package.json',
      '@@ -0,0 +1 @@',
      '+{}',
      'diff --git garbled rename',
      'rename from app/old/route.ts',
      'rename to app/new/route.ts',
      '',
    ].join('\n')
    const surfaces = parseDiffSurfaces(diff)
    expect(surfaces.files).toEqual(['"lib/old.ts"'])
    expect(surfaces.routes).toEqual(['/old'])
    expect(surfaces.packageJsons).toEqual([{ before: 'package.json', after: 'package.json' }])
    expect(surfaces.warnings).toEqual([
      "A diff block's paths could not be read, so its removals were not checked: garbled again",
    ])
  })

  it('reads a renamed package.json as its old and new paths', () => {
    const diff = [
      'diff --git a/old/package.json b/new/package.json',
      'rename from old/package.json',
      'rename to new/package.json',
      '',
    ].join('\n')
    expect(parseDiffSurfaces(diff).packageJsons).toEqual([
      { before: 'old/package.json', after: 'new/package.json' },
    ])
  })
})

describe('routeParser', () => {
  it('defaults to the App Router layout', () => {
    expect(routeParser(undefined)).toBe(appRouterRoute)
    expect(routeParser([])).toBe(appRouterRoute)
  })

  it('reads routes from configured patterns, dropping groups and dynamic segments', () => {
    const parse = routeParser([
      'src/routes/{route}/+page.svelte',
      'pages/{route}.tsx',
      'x/*/{route}',
    ])
    expect(parse('web/src/routes/(app)/billing/[id]/+page.svelte')).toBe('/billing')
    expect(parse('src/routes/+page.svelte')).toBeUndefined()
    expect(parse('pages/api/users.tsx')).toBe('/api/users')
    expect(parse('x/y/z/w')).toBe('/z/w')
    expect(parse('src/lib/page.svelte')).toBeUndefined()
    expect(parse('a+b.tsx')).toBeUndefined()
  })
})

describe('routeParser with keepDynamic', () => {
  it('keeps dynamic segments but still drops groups', () => {
    expect(appRouterRoute('app/(g)/products/[id]/page.tsx', true)).toBe('/products/[id]')
    const parse = routeParser(['src/routes/{route}/+page.svelte'])
    expect(parse('src/routes/(g)/billing/[id]/+page.svelte', true)).toBe('/billing/[id]')
  })
})
