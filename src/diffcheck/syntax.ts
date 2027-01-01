import { Lang, parse, type SgNode } from '@ast-grep/napi'

/** The callee that stands for a call whose opening line is outside the hunk. */
export const CUT = '__cut'

/**
 * What can surround a hunk, as text before and after it on its first and last lines, so rows do not
 * move: nothing, an object literal, or the arguments of a call that opened above the hunk.
 */
const FRAMES = [
  ['', ''],
  ['({', '})'],
  [`${CUT}(() => {`, ''],
  [`${CUT}({`, ''],
  [`${CUT}(`, ')'],
  ['', '})'],
  ['({', '}})'],
] as const

const LANGS: readonly [RegExp, Lang][] = [
  [/\.[cm]?ts$/, Lang.TypeScript],
  // The TSX grammar reads JavaScript too, so every file has the same node kinds.
  [/\.(?:tsx|[cm]?jsx?)$/, Lang.Tsx],
]

const langOf = (path: string): Lang | undefined =>
  LANGS.find(([pattern]) => pattern.test(path))?.[1]

/** Whether the file is JavaScript or TypeScript, which ast-grep reads without another grammar. */
export const isCode = (path: string): boolean => langOf(path) !== undefined

/** One side of a hunk as a syntax tree, and where each of its lines starts in the parsed text. */
export interface Tree {
  root: SgNode
  /** Whether the grammar reads JSX: a search for a kind of node it lacks throws. */
  jsx: boolean
  starts: number[]
  /** The text the parser could not read. */
  unread: SgNode[]
}

/** A hunk parsed in the frame that leaves the least text unread, and the text put before it. */
export interface Framed {
  root: SgNode
  before: string
  unread: SgNode[]
}

/** The text the parser could not read. It fills in a missing quote, bracket or value with an empty token. */
export const unreadIn = (root: SgNode): SgNode[] =>
  root.findAll({ rule: { any: [{ kind: 'ERROR' }, { regex: '^$' }] } })

/** Parses text in each frame, given as the text before and after it. The first of the best frames wins. */
export function parseFramed(
  path: string,
  text: string,
  frames: readonly (readonly [string, string])[],
): Framed {
  const read = frames.map(([before, after]) => {
    const root = parse(langOf(path)!, `${before}${text}\n${after}`).root()
    const unread = unreadIn(root)
    // `timeout: 20` alone is a label before a statement; in a hunk it is a key of an object.
    const labels = root.findAll({
      rule: { kind: 'labeled_statement', has: { field: 'body', regex: '^[^;{]*;?$' } },
    })
    const size = [...unread, ...labels].reduce((sum, node) => sum + node.text().length + 1, 0)
    return { root, before, unread, size }
  })
  return read.reduce((best, next) => (next.size < best.size ? next : best))
}

const trees = new WeakMap<readonly string[], Tree>()

/**
 * The syntax tree of one side of a hunk in a file `isCode` accepts. A hunk is a fragment, so each frame
 * is tried and the one that leaves the least text unread wins.
 */
export function treeOf(path: string, side: readonly string[]): Tree {
  const known = trees.get(side)
  if (known) return known
  const { root, before, unread } = parseFramed(path, side.join('\n'), FRAMES)
  let at = before.length
  const starts = side.map((text) => {
    const start = at
    at += text.length + 1
    return start
  })
  const tree = { root, jsx: langOf(path) === Lang.Tsx, starts, unread }
  trees.set(side, tree)
  return tree
}

/** `read` computed once for each tree: a rule asks about every line of a hunk. */
export function perTree<T>(read: (tree: Tree) => T): (tree: Tree) => T {
  const known = new WeakMap<Tree, { value: T }>()
  return (tree) => {
    const found = known.get(tree) ?? { value: read(tree) }
    known.set(tree, found)
    return found.value
  }
}
