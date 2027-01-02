import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { parse, Lang } from '@ast-grep/napi'
import { describe, expect, it } from 'vitest'

/** The programs on top of the modules; no module may depend on one. */
const PROGRAMS = ['cli', 'mcp']

/** One import from a file of one module to a file of another. */
interface Crossing {
  from: string
  to: string
  file: string
}

const moduleOf = (file: string): string => file.split(sep)[0]!

/** The relative paths a file imports, re-exports or loads with `import()`. */
function importedPaths(source: string): string[] {
  const root = parse(Lang.TypeScript, source).root()
  const statements = root.findAll({
    rule: {
      kind: 'string_fragment',
      regex: '^\\.\\.?/',
      inside: {
        kind: 'string',
        inside: {
          any: [
            { kind: 'import_statement' },
            { kind: 'export_statement' },
            { kind: 'arguments', inside: { kind: 'call_expression', has: { kind: 'import' } } },
          ],
        },
      },
    },
  })
  return statements.map((node) => node.text())
}

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) =>
  file.endsWith('.ts'),
)
const crossings: Crossing[] = files.flatMap((file) =>
  importedPaths(readFileSync(join('src', file), 'utf8'))
    .map((path) => ({ from: moduleOf(file), to: moduleOf(normalize(join(dirname(file), path))) }))
    .filter(({ from, to }) => from !== to)
    .map((edge) => ({ ...edge, file })),
)

/** The modules left after repeatedly taking away each one that imports none of the others. */
function circular(edges: readonly Crossing[]): Set<string> {
  const left = new Set(edges.flatMap(({ from, to }) => [from, to]))
  for (let before = -1; before !== left.size;) {
    before = left.size
    for (const name of left) {
      if (!edges.some(({ from, to }) => from === name && left.has(to))) left.delete(name)
    }
  }
  return left
}

describe('module boundaries', () => {
  it('reads static, type-only, re-exported and dynamic imports', () => {
    const source = `
      import { a } from '../a/index.js'
      import type { B } from '../b/index.js'
      export { c } from '../c/index.js'
      const d = await import('../d/index.js')
      const text = '../not-an-import.js'
    `
    expect(importedPaths(source)).toEqual(['a', 'b', 'c', 'd'].map((name) => `../${name}/index.js`))
  })

  it('keeps every module independent of the CLI and the MCP server', () => {
    const wrong = crossings.filter(({ from, to }) => PROGRAMS.includes(to) && from !== 'cli')
    expect(wrong).toEqual([])
  })

  it('has no modules that import each other, directly or through others', () => {
    const inCircle = circular(crossings)
    expect(crossings.filter(({ from, to }) => inCircle.has(from) && inCircle.has(to))).toEqual([])
  })

  it('finds a circle that runs through three modules', () => {
    const edge = (from: string, to: string) => ({ from, to, file: `${from}/x.ts` })
    const edges = [edge('a', 'b'), edge('b', 'c'), edge('c', 'a'), edge('c', 'lib')]
    expect(circular(edges)).toEqual(new Set(['a', 'b', 'c']))
  })
})
