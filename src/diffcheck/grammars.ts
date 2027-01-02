import { parse, registerDynamicLanguage, type SgNode } from '@ast-grep/napi'
import bash from '@ast-grep/lang-bash'

/**
 * Whether the file is a shell script, by its extension or by having none, as in `bin/deploy`. A name such
 * as `Dockerfile` or `Makefile` is another format.
 */
export const isScript = (path: string): boolean =>
  /(?:^|\/)(?:[^/]+\.(?:ba)?sh|(?![^/]*file$)[^/.]+)$/i.test(path)

let loaded: boolean | undefined

/** Registers the grammar, which can be done only once. False on a platform with no prebuilt parser. */
function load(): boolean {
  try {
    registerDynamicLanguage({ bash })
    return true
  } catch {
    return false
  }
}

/** The syntax tree of shell text, or `undefined` when the grammar cannot be loaded here. */
export function parseShell(text: string): SgNode | undefined {
  loaded ??= load()
  return loaded ? parse('bash', text).root() : undefined
}

/** The tokens of a tree in order. It keeps its own stack, since a long expression nests very deep. */
export function leavesOf(root: SgNode): SgNode[] {
  const leaves: SgNode[] = []
  const stack = [root]
  for (let node = stack.pop(); node; node = stack.pop()) {
    const children = node.children()
    if (children.length === 0) leaves.push(node)
    for (const child of children.reverse()) stack.push(child)
  }
  return leaves
}
