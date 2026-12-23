import { describe, expect, it } from 'vitest'
import { parseDiffSurfaces, removedScripts } from '../src/pr/diff-surfaces.js'
import { appRouterRoute } from '../src/pr/routes.js'
import { buildSearchTerms } from '../src/pr/supersession.js'

function edit(path: string, ...lines: string[]): string {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,9 +1,9 @@\n${lines.join('\n')}\n`
}

describe('parseDiffSurfaces', () => {
  it('reads every export form and ignores a re-added export', () => {
    const diff = edit(
      'src/a.ts',
      '-export function alphaFn() {}',
      '-export default async function betaFn() {}',
      '-export class GammaClass {}',
      '-export const deltaConst = 1',
      '-export type EpsilonType = string',
      '-export interface ZetaShape {}',
      '-export enum EtaEnum {}',
      '-export { thetaOne, iotaTwo as kappaThree }',
      '-export type { LambdaType }',
      "-export * from './mu-module.js'",
      '-export * as nu from "./xi-dir/omicron"',
      '-export function movedFn() {}',
      '+export function movedFn() {}',
      ' export {',
      '-  pi,',
      '-  type rho as sigma,',
      '-  tau }',
      ' const unchanged = 1',
      ' not an export',
      '\\ No newline at end of file',
    )
    const { exports } = parseDiffSurfaces(diff)
    expect(exports).toEqual([
      'alphaFn',
      'betaFn',
      'GammaClass',
      'deltaConst',
      'EpsilonType',
      'ZetaShape',
      'EtaEnum',
      'thetaOne',
      'kappaThree',
      'LambdaType',
      'mu-module',
      'nu',
      'pi',
      'sigma',
      'tau',
    ])
  })

  it('reads names removed deep in a multi-line export block from the hunk header', () => {
    const hunk = (heading: string) =>
      [
        'diff --git a/src/index.ts b/src/index.ts',
        '--- a/src/index.ts',
        '+++ b/src/index.ts',
        `@@ -20,9 +20,6 @@ ${heading}`,
        '   keepOne,',
        '-  alpha,',
        '-  type beta as gamma,',
        '   keepTwo,',
        '-  delta',
        ' } from "./x.js"',
        ' const after = 1',
        '@@ -90,3 +87,2 @@ export {',
        '-  epsilon,',
        ' }',
        '@@ -99,3 +99,2 @@',
        '-  zeta,',
        '',
      ].join('\n')
    expect(parseDiffSurfaces(hunk('export {')).exports).toEqual([
      'alpha',
      'gamma',
      'delta',
      'epsilon',
    ])
    expect(parseDiffSurfaces(hunk('export type {')).exports).toContain('alpha')
    expect(parseDiffSurfaces(hunk('export { a } from "./a.js"')).exports).toEqual(['epsilon'])
    expect(parseDiffSurfaces(hunk('function other() {')).exports).toEqual(['epsilon'])
  })

  it('tracks export blocks separately on the old and new side', () => {
    const diff = edit(
      'src/a.ts',
      ' export {',
      '-  alpha }',
      '+  alpha,',
      '+  beta,',
      '+}',
      ' const next = 1',
    )
    expect(parseDiffSurfaces(diff).exports).toEqual([])
    const dropped = edit('src/a.ts', ' export {', '-  alpha,', '-  beta }', '+  alpha,', '+}')
    expect(parseDiffSurfaces(dropped).exports).toEqual(['beta'])
  })

  it('reads deleted files, routes, renames and package.json paths', () => {
    const diff = [
      'diff --git a/src/app/(group)/billing/[id]/page.tsx b/src/app/(group)/billing/[id]/page.tsx',
      'deleted file mode 100644',
      'diff --git a/lib.ts b/lib.ts',
      'deleted file mode 100644',
      '@@ -1 +0,0 @@',
      '-export const libThing = 1',
      'diff --git a/app/old/route.ts b/app/new/route.ts',
      'similarity index 90%',
      'rename from app/old/route.ts',
      'rename to app/new/route.ts',
      'diff --git a/app/page.tsx b/app/page.tsx',
      'deleted file mode 100644',
      'diff --git a/pkg/package.json b/pkg/package.json',
      '@@ -1 +1 @@',
      'diff --git a/gone/package.json b/gone/package.json',
      'deleted file mode 100644',
      'diff --git a/README.md b/README.md',
      '@@ -1 +1 @@',
      '-export function notCode() {}',
      'diff --git x',
      '@@ -1 +1 @@',
      '',
    ].join('\n')
    const surfaces = parseDiffSurfaces(diff)
    expect(surfaces.files).toEqual([
      '"src/app/(group)/billing/[id]/page.tsx"',
      'lib.ts',
      '"app/page.tsx"',
      '"gone/package.json"',
    ])
    expect(surfaces.routes).toEqual(['/billing', '/old'])
    expect(surfaces.packageJsons).toEqual([
      { before: 'pkg/package.json', after: 'pkg/package.json' },
      { before: 'gone/package.json', after: 'gone/package.json' },
    ])
    expect(surfaces.warnings).toEqual([expect.stringContaining('paths could not be read')])
    expect(surfaces.exports).toEqual(['libThing'])
  })

  it('maps only App Router files to a route', () => {
    expect(appRouterRoute('src/lib/page.tsx')).toBeUndefined()
    expect(appRouterRoute('app/page.tsx')).toBeUndefined()
    expect(appRouterRoute('app/api/users/route.ts')).toBe('/api/users')
  })

  it('accepts a custom route parser', () => {
    const diff = 'diff --git a/pages/x.ts b/pages/x.ts\ndeleted file mode 100644\n'
    expect(parseDiffSurfaces(diff, (p) => `/custom/${p}`).routes).toEqual(['/custom/pages/x.ts'])
  })
})

describe('removedScripts', () => {
  it('lists scripts present in base and absent from head', () => {
    const base = JSON.stringify({ scripts: { build: 'a', old: 'b' } })
    expect(removedScripts(base, JSON.stringify({ scripts: { build: 'a' } }))).toEqual(['old'])
    expect(removedScripts(base, JSON.stringify({}))).toEqual(['build', 'old'])
    expect(removedScripts('', base)).toEqual([])
    expect(removedScripts('{"scripts": null}', base)).toEqual([])
    expect(removedScripts('null', base)).toEqual([])
    expect(removedScripts(base, '  \n')).toEqual(['build', 'old'])
    expect(() => removedScripts(base, '{ nope')).toThrow(SyntaxError)
    expect(() => removedScripts('{ nope', base)).toThrow(SyntaxError)
  })
})

describe('buildSearchTerms', () => {
  const surfaces = {
    files: ['"src/widget.ts"', 'index', 'ab'],
    exports: ['Widget', 'WIDGET', 'utils'],
    routes: ['/billing'],
    scripts: ['legacy-build'],
    packageJsons: [],
    warnings: [],
  }

  it('orders, filters, de-duplicates and limits terms', () => {
    expect(buildSearchTerms(surfaces)).toEqual([
      '"src/widget.ts"',
      'Widget',
      '/billing',
      'legacy-build',
    ])
    expect(buildSearchTerms(surfaces, { limit: 2 })).toEqual(['"src/widget.ts"', 'Widget'])
    expect(buildSearchTerms(surfaces, { stoplist: ['widget'] })).toContain('utils')
    expect(
      buildSearchTerms({ ...surfaces, files: [], exports: [], routes: [], scripts: [] }),
    ).toEqual([])
  })

  it('drops framework export names, but keeps a script of that name', () => {
    const exports = ['metadata', 'dynamic', 'POST', 'Metadata']
    const none = { ...surfaces, files: [], routes: [], scripts: [] }
    expect(buildSearchTerms({ ...none, exports })).toEqual(['Metadata'])
    expect(buildSearchTerms({ ...none, exports, scripts: ['register'] })).toContain('register')
  })
})
