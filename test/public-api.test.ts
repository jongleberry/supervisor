import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const PACKAGE = '@jongleberry/supervisor'
const { exports: declared } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  exports: Record<string, string | { types: string; default: string }>
}
const modules = Object.entries(declared).flatMap(([path, target]) =>
  typeof target === 'string' ? [] : [{ path: path.slice('./'.length), target }],
)

/** The section of docs/library.md about each import path. */
const sections = new Map(
  readFileSync('docs/library.md', 'utf8')
    .split('\n## ')
    .map((section) => [section.split('\n', 1)[0]!, section]),
)

describe.each(modules)('the public import path $path', ({ path, target }) => {
  const source = target.default.replace('./dist/', '../src/').replace(/\.js$/, '.ts')

  it('points at the index of a module, and at its types', () => {
    expect(source).toBe(`../src/${path}/index.ts`)
    expect(existsSync(new URL(source, import.meta.url))).toBe(true)
    expect(target.types).toBe(target.default.replace(/\.js$/, '.d.ts'))
  })

  it('documents each function it exports, and no other', async () => {
    const loaded = (await import(source)) as Record<string, unknown>
    const functions = Object.keys(loaded).filter(
      (name) => typeof loaded[name] === 'function' && !/^[A-Z]/.test(name),
    )
    const section = sections.get(`\`${PACKAGE}/${path}\``) ?? ''
    const documented = [...section.matchAll(/^\| `(\w+)` /gm)].map(([, name]) => name)
    expect(documented.toSorted()).toEqual(functions.toSorted())
  })
})
