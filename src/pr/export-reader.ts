import type { SgNode } from '@ast-grep/napi'
import { parseFramed } from '../diffcheck/syntax.js'

interface Name {
  name: string
  row: number
  /** The row of the `export` that exports it. */
  header: number
}

interface Exports {
  names: Name[]
  /** The rows whose change can add or remove a name that was not read. */
  cut: number[]
}

/** The names a declarator binds: its own, or each one in a destructuring pattern. */
function bound(node: SgNode): SgNode[] {
  switch (node.kind()) {
    case 'identifier':
    case 'shorthand_property_identifier_pattern':
      // The parser adds an empty name where one is missing.
      return node.text() === '' ? [] : [node]
    case 'pair_pattern':
      return bound(node.field('value')!)
    case 'variable_declarator':
      return bound(node.field('name')!)
    case 'assignment_pattern':
    case 'object_assignment_pattern':
      return bound(node.field('left')!)
    case 'object_pattern':
    case 'array_pattern':
    case 'rest_pattern':
    case 'lexical_declaration':
    case 'variable_declaration':
    case 'ambient_declaration':
      return node.children().flatMap(bound)
    default: {
      // A function, class, type, interface, enum or namespace.
      const name = node.field('name')
      return name ? [name] : []
    }
  }
}

export const rowOf = (node: SgNode): number => node.range().start.line
const headerOf = (statement: SgNode): number =>
  rowOf(statement.children().find((node) => node.kind() === 'export')!)

/** The exports whose end is outside the hunk: what follows their keywords. */
function cutExports(error: SgNode): Exports & { isDefault: boolean } {
  const found = { names: [] as Name[], cut: [] as number[], isDefault: false }
  for (const node of error.children().filter((child) => child.kind() === 'export')) {
    const header = rowOf(node)
    const rest = node.nextAll()
    const isList = /^(?:const|let|var)$/.test(String(rest[0]?.kind()))
    const isDefault = rest[0]?.kind() === 'default'
    found.isDefault ||= isDefault
    const names: SgNode[] = []
    // `export default connect(` exports a value, which has no name.
    let isStart = !(isDefault && rest[1]?.kind() === 'identifier')
    for (const next of rest) {
      const kind = String(next.kind())
      if (next.isNamed()) {
        if (isStart) names.push(...bound(next))
        isStart = false
      } else if (kind === ',') isStart = isList
      else if (/^[[({<]$/.test(kind)) {
        // Names follow the bracket of a destructuring pattern, and a value's contents follow any other.
        if (!isList || names.length > 0) break
        found.cut.push(header)
      }
    }
    found.names.push(...names.map((name) => ({ name: name.text(), row: rowOf(name), header })))
  }
  return found
}

/** The exports of a tree's complete export statements. */
export function exportedIn(root: SgNode): Exports {
  const found: Exports = { names: [], cut: [] }
  for (const statement of root.findAll({ rule: { kind: 'export_statement' } })) {
    const header = headerOf(statement)
    const add = (node: SgNode, name = node.text()) =>
      found.names.push({ name, row: rowOf(node), header })
    // `export * from './widget.js'` is searched by the name of its module.
    if (statement.children()[1]!.kind() === '*') {
      const path = statement.field('source')!.text().slice(1, -1)
      add(statement, path.replace(/^.*\//, '').replace(/\.[jt]sx?$/, ''))
    }
    for (const node of statement.children()) {
      if (node.kind() === 'namespace_export') add(node.children().find((name) => name.isNamed())!)
      if (node.kind() !== 'export_clause') continue
      for (const item of node.children().filter((child) => child.kind() === 'export_specifier'))
        add(item.field('alias') ?? item.field('name')!)
    }
    const declared = statement.field('declaration')
    if (!declared) continue
    for (const node of bound(declared)) add(node)
    // A destructuring pattern always has a value, so one without it ends outside the hunk.
    const isCut = (node: SgNode) =>
      String(node.field('name')?.kind()).endsWith('_pattern') && !node.field('value')
    if (declared.children().some(isCut)) found.cut.push(header)
  }
  return found
}

export const isExport = (line: string): boolean => /^export\b/.test(line)

/**
 * One export, parsed without the lines above it: a hunk that starts inside a comment or a list, or an
 * export cut off above this one, hides it from the parser.
 */
export function exportAlone(path: string, lines: readonly string[]): Exports {
  const { root, unread } = parseFramed(path, lines.join('\n'), [
    ['', ''],
    ['', '}'],
  ])
  const { names, cut } = exportedIn(root)
  const rest = unread.map(cutExports)
  names.push(...rest.flatMap((found) => found.names))
  // A default export can have no name.
  const isNamed = names.some(({ header }) => header === 0) || rest.some((found) => found.isDefault)
  const isLost = unread.length > 0 && !isNamed
  // What the parser could not read can be on any line.
  return isLost || rest.some((found) => found.cut.length > 0)
    ? { names, cut: [...lines.keys()] }
    : { names, cut }
}
