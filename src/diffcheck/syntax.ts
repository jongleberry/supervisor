import { Lang, parse, type SgNode } from '@ast-grep/napi'

const LANGS: readonly [RegExp, Lang][] = [
  [/\.[cm]?ts$/, Lang.TypeScript],
  // The TSX grammar reads JavaScript too, so every file has the same node kinds.
  [/\.(?:tsx|[cm]?jsx?)$/, Lang.Tsx],
]

const langOf = (path: string): Lang | undefined =>
  LANGS.find(([pattern]) => pattern.test(path))?.[1]

/** Whether the file is JavaScript or TypeScript, which ast-grep reads without another grammar. */
export const isCode = (path: string): boolean => langOf(path) !== undefined

/** A hunk parsed in the frame that leaves the least text unread, and the text put before it. */
export interface Framed {
  root: SgNode
  before: string
  /** The text the parser could not read. */
  unread: SgNode[]
}

/** The text the parser could not read. It fills in a missing quote, bracket or value with an empty token. */
const unreadIn = (root: SgNode): SgNode[] =>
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
