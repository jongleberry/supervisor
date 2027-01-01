import type { SgNode } from '@ast-grep/napi'
import { parseFramed } from '../diffcheck/syntax.js'

interface Side {
  lines: string[]
  /** The indexes of the changed lines. */
  changed: Set<number>
}

interface Hunk {
  /** The line above the hunk that Git names in its header, when it opens an export. */
  heading: string
  before: Side
  after: Side
}

/** The exported names on the changed lines of a side, and whether a changed export could not be read. */
interface Names {
  names: string[]
  unread: boolean
}

function hunksOf(lines: readonly string[]): Hunk[] {
  const side = (): Side => ({ lines: [], changed: new Set() })
  const hunks: Hunk[] = []
  for (const line of lines) {
    if (line.startsWith('@@')) {
      const heading = line.replace(/^@@[^@]*@@ ?/, '')
      hunks.push({
        heading: heading.startsWith('export') ? `${heading}\n` : '',
        before: side(),
        after: side(),
      })
      continue
    }
    const hunk = hunks.at(-1)!
    const sides = { '-': [hunk.before], '+': [hunk.after], ' ': [hunk.before, hunk.after] }
    for (const { lines: text, changed } of sides[line[0] as '-' | '+' | ' '] ?? []) {
      const at = text.push(line.slice(1)) - 1
      if (line[0] !== ' ') changed.add(at)
    }
  }
  return hunks
}

/** The names a declarator binds: its own, or each one in a destructuring pattern. */
function bound(node: SgNode): SgNode[] {
  switch (node.kind()) {
    case 'identifier':
    case 'shorthand_property_identifier_pattern':
      return [node]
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

/** The names of an export whose end is outside the hunk: what follows its keywords. */
function cutNames(error: SgNode): SgNode[] {
  return error
    .children()
    .filter((node) => node.kind() === 'export')
    .flatMap((node) => bound(node.nextAll().find((next) => next.isNamed()) ?? node))
}

function namesIn(path: string, side: Side, heading: string): Names {
  const text = side.lines.join('\n')
  const frames = [heading, ''].flatMap((open) => [[open, ''] as const, [open, '}'] as const])
  const { root, before, unread } = parseFramed(path, text, frames)
  const all = (kind: string) => root.findAll({ rule: { kind } })
  const above = before === '' ? 0 : 1
  const rowOf = (node: SgNode) => node.range().start.line - above
  const exported = [
    ...all('export_specifier').map((node) => node.field('alias') ?? node.field('name')!),
    ...all('namespace_export').flatMap((node) => node.children().filter((name) => name.isNamed())),
    ...all('export_statement').flatMap((node) => {
      const declared = node.field('declaration')
      return declared ? bound(declared) : []
    }),
    ...unread.flatMap(cutNames),
  ].map((node) => ({ name: node.text(), row: rowOf(node) }))
  // `export * from './widget.js'` is searched by the name of its module.
  const modules = all('export_statement')
    .filter((node) => node.children()[1]!.kind() === '*')
    .map((node) => ({
      name: node
        .field('source')!
        .text()
        .slice(1, -1)
        .split('/')
        .pop()!
        .replace(/\.[jt]sx?$/, ''),
      row: rowOf(node),
    }))
  const read = [...exported, ...modules].sort((a, b) => a.row - b.row)
  const rows = new Set(read.map(({ row }) => row))
  const isLost = (node: SgNode): boolean => {
    const from = rowOf(node)
    const lines = node.text().split('\n')
    const start = lines.findIndex((line, i) => /^export\b/.test(line) && !rows.has(from + i))
    return start >= 0 && lines.some((_, i) => i >= start && side.changed.has(from + i))
  }
  return {
    names: read.filter(({ row }) => side.changed.has(row)).map(({ name }) => name),
    unread: unread.some(isLost),
  }
}

/** The exports that the hunks of a file ast-grep reads remove and do not add back. */
export function removedExports(lines: readonly string[], path: string): Names {
  const hunks = hunksOf(lines)
  const removed = hunks.map(({ before, heading }) => namesIn(path, before, heading))
  const added = new Set(hunks.flatMap(({ after, heading }) => namesIn(path, after, heading).names))
  return {
    names: [...new Set(removed.flatMap(({ names }) => names))].filter((name) => !added.has(name)),
    unread: removed.some(({ unread }) => unread),
  }
}
