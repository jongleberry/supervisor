import { isScript, leavesOf, parseAs } from './grammars.js'
import type { DiffLine } from './types.js'

const isComment = (node: { kind(): unknown }): boolean => node.kind() === 'comment'

const known = new WeakMap<readonly string[], readonly string[]>()

/**
 * The lines of a script without their comments, or as they are when the grammar cannot read all of them. `#[`
 * stays: it starts a Rust attribute, such as `#[ignore]`, in a here-document that can open above the hunk.
 */
function withoutComments(side: readonly string[]): readonly string[] {
  const text = `${side.join('\n')}\n`
  const root = parseAs('bash', text)
  // After an error, a quote may be paired wrong, and what looks like a comment be part of a string.
  if (!root || root.find({ rule: { kind: 'ERROR' } })) return side
  let [code, end] = ['', 0]
  for (const comment of leavesOf(root, isComment).filter(isComment)) {
    if (comment.text().startsWith('#[')) continue
    const { start, end: after } = comment.range()
    code += text.slice(end, start.index)
    end = after.index
  }
  return `${code}${text.slice(end)}`.split('\n')
}

/**
 * The text of a line that settings are matched in: a shell script's has no comment when the grammar reads
 * the whole hunk without an error. The rest of it stays text, since a script holds commands and, in
 * here-documents and quotes, code in other languages.
 */
export function settingText(path: string, { side, at, text }: DiffLine): string {
  if (!isScript(path)) return text
  const lines = known.get(side) ?? withoutComments(side)
  known.set(side, lines)
  return lines[at]!
}
