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

interface Name {
  name: string
  row: number
}

const nameAt = (node: SgNode): Name => ({ name: node.text(), row: node.range().start.line })

/** The names that the complete export statements of a tree export. */
function exportedIn(root: SgNode): Name[] {
  const all = (kind: string) => root.findAll({ rule: { kind } })
  const statements = all('export_statement')
  // `export * from './widget.js'` is searched by the name of its module.
  const modules = statements
    .filter((node) => node.children()[1]!.kind() === '*')
    .map((node) => {
      const path = node.field('source')!.text().slice(1, -1)
      return { ...nameAt(node), name: path.replace(/^.*\//, '').replace(/\.[jt]sx?$/, '') }
    })
  return [
    ...all('export_specifier').map((node) => node.field('alias') ?? node.field('name')!),
    ...all('namespace_export').flatMap((node) => node.children().filter((name) => name.isNamed())),
    ...statements.flatMap((node) => {
      const declared = node.field('declaration')
      return declared ? bound(declared) : []
    }),
  ]
    .map(nameAt)
    .concat(modules)
}

const isExport = (line: string): boolean => /^export\b/.test(line)

/**
 * The names of one export, parsed without the lines above it: a hunk that starts inside a comment or a
 * list, or an export cut off above this one, hides it from the parser.
 */
function namesAlone(path: string, lines: readonly string[]): { names: Name[]; unread: boolean } {
  const { root, unread } = parseFramed(path, lines.join('\n'), [
    ['', ''],
    ['', '}'],
  ])
  const names = [...exportedIn(root), ...unread.flatMap(cutNames).map(nameAt)]
  return { names, unread: unread.length > 0 && !names.some(({ row }) => row === 0) }
}

function namesIn(path: string, side: Side, heading: string): Names {
  const text = side.lines.join('\n')
  const frames = [heading, ''].flatMap((open) => [[open, ''] as const, [open, '}'] as const])
  const { root, before, unread } = parseFramed(path, text, frames)
  const lines = before === '' ? side.lines : [before.trimEnd(), ...side.lines]
  const above = lines.length - side.lines.length
  const isChanged = (row: number) => side.changed.has(row - above)
  const names = exportedIn(root)
  const read = new Set(names.map(({ row }) => row))
  const isUnread = (row: number) =>
    unread.some((node) => node.range().start.line <= row && row <= node.range().end.line)
  let isLost = false
  for (const [at, line] of lines.entries()) {
    if (!isExport(line) || read.has(at) || !isUnread(at)) continue
    const next = lines.findIndex((other, row) => row > at && isExport(other))
    const own = lines.slice(at, next < 0 ? undefined : next)
    const alone = namesAlone(path, own)
    names.push(...alone.names.map(({ name, row }) => ({ name, row: row + at })))
    isLost ||= alone.unread && own.some((_, row) => isChanged(row + at))
  }
  return {
    names: names
      .filter(({ row }) => isChanged(row))
      .sort((one, other) => one.row - other.row)
      .map(({ name }) => name),
    unread: isLost,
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
