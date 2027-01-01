import { parse, registerDynamicLanguage, type SgNode } from '@ast-grep/napi'
import go from '@ast-grep/lang-go'
import java from '@ast-grep/lang-java'
import python from '@ast-grep/lang-python'
import rust from '@ast-grep/lang-rust'

/** A language read with an ast-grep grammar that is not built in. */
export type Language = 'go' | 'java' | 'python' | 'rust'

const LANGUAGES: readonly [RegExp, Language][] = [
  [/\.go$/, 'go'],
  [/\.java$/, 'java'],
  [/\.py$/, 'python'],
  [/\.rs$/, 'rust'],
]

/** The language of a file that has a grammar here, whether or not the grammar loads. */
export const languageOf = (path: string): Language | undefined =>
  LANGUAGES.find(([pattern]) => pattern.test(path))?.[1]

let loaded: boolean | undefined

/** Registers the grammars, which can be done only once. False on a platform with no prebuilt parser. */
function load(): boolean {
  try {
    registerDynamicLanguage({ go, java, python, rust })
    return true
  } catch {
    return false
  }
}

/** The syntax tree of the text, or `undefined` when the grammars cannot be loaded here. */
export function parseAs(language: Language, text: string): SgNode | undefined {
  loaded ??= load()
  return loaded ? parse(language, text).root() : undefined
}
