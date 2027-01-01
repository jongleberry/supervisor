import { parse, registerDynamicLanguage, type SgNode } from '@ast-grep/napi'
import bash from '@ast-grep/lang-bash'
import go from '@ast-grep/lang-go'
import java from '@ast-grep/lang-java'
import python from '@ast-grep/lang-python'
import rust from '@ast-grep/lang-rust'
import toml from '@ast-grep/lang-toml'

/** A language whose tests and settings are read with an ast-grep grammar that is not built in. */
export type Language = 'go' | 'java' | 'python' | 'rust'

/** What ast-grep splits into tokens here: a language, or a format with settings and no tests. */
export type Grammar = Language | 'json' | 'toml'

const LANGUAGES: readonly [RegExp, Language][] = [
  [/\.go$/, 'go'],
  [/\.java$/, 'java'],
  [/\.py$/, 'python'],
  [/\.rs$/, 'rust'],
]

/** The language of a file with a grammar here, whether or not the grammar loads. */
export const languageOf = (path: string): Language | undefined =>
  LANGUAGES.find(([pattern]) => pattern.test(path))?.[1]

/**
 * Whether the file is a shell script, by its extension or by having none, as in `bin/deploy`. A name such
 * as `Dockerfile` or `Makefile` is another format.
 */
export const isScript = (path: string): boolean =>
  /(?:^|\/)(?:[^/]+\.(?:ba)?sh|(?![^/]*file$)[^/.]+)$/i.test(path)

/** What reads the settings of a file, whether or not the grammar loads. */
export function grammarOf(path: string): Grammar | undefined {
  if (/\.json[c5]?$/.test(path)) return 'json'
  if (path.endsWith('.toml')) return 'toml'
  return languageOf(path)
}

let loaded: boolean | undefined

/** Registers the grammars, which can be done only once. False on a platform with no prebuilt parser. */
function load(): boolean {
  try {
    registerDynamicLanguage({ bash, go, java, python, rust, toml })
    return true
  } catch {
    return false
  }
}

/**
 * The syntax tree of the text, or `undefined` when the grammars cannot be loaded here. JSON is read as
 * TypeScript, which is built in and has the same tokens, and comments too.
 */
export function parseAs(language: Grammar | 'bash', text: string): SgNode | undefined {
  if (language === 'json') return parse('TypeScript', text).root()
  loaded ??= load()
  return loaded ? parse(language, text).root() : undefined
}

/**
 * The tokens of a tree in order, with a node that `isWhole` accepts kept as one. It keeps its own stack,
 * since a long expression nests very deep.
 */
export function leavesOf(root: SgNode, isWhole?: (node: SgNode) => boolean): SgNode[] {
  const leaves: SgNode[] = []
  const stack = [root]
  for (let node = stack.pop(); node; node = stack.pop()) {
    const children = isWhole?.(node) ? [] : node.children()
    if (children.length === 0) leaves.push(node)
    for (const child of children.reverse()) stack.push(child)
  }
  return leaves
}
