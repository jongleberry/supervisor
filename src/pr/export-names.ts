import { freshScan, readDeclarators, type DeclScan } from './declarators.js'

const DECL_RE =
  /^export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|type|interface|enum)\s+([\w$]+)/
const BRACE_RE = /^export\s*(?:type\s*)?\{([^}]*)(\})?/
const STAR_RE = /^export\s*\*\s*(?:as\s+([\w$]+)\s+)?from\s*['"]([^'"]+)['"]/

function braceNames(text: string): string[] {
  return text
    .split(',')
    .map((part) => part.trim().replace(/^type\s+/, ''))
    .filter((part) => part !== '')
    .map((part) => part.split(/\s+as\s+/).pop()!)
}

/** Where one side of the diff stands: inside an `export {` block, or a `const` declarator list. */
export interface Side {
  block: boolean
  decl: DeclScan | null
}

export interface Read {
  names: string[]
  side: Side
  /** A declarator whose name could not be read. */
  unread?: boolean
}

export const NO_SIDE: Side = { block: false, decl: null }

export function exportNames(content: string, side: Side): Read {
  // A new `export` ends a list that stopped on a stray trailing comma.
  if (side.decl && !/^export\b/.test(content)) {
    const read = readDeclarators(content, side.decl)
    // A member line inside a destructure's own brackets has no names to read either.
    return {
      names: read.names,
      side: { block: false, decl: read.scan },
      unread: read.unread || side.decl.pattern > 0,
    }
  }
  if (side.block) {
    return {
      names: braceNames(content.replace(/\}.*$/, '')),
      side: { block: !content.includes('}'), decl: null },
    }
  }
  const brace = BRACE_RE.exec(content)
  if (brace) {
    return { names: braceNames(brace[1]!), side: { block: brace[2] === undefined, decl: null } }
  }
  // A leading destructure (`export const { a, b } = x`) has no single name to report.
  const pattern = /^export\s+(?:declare\s+)?(?:const|let|var)\s*(?=[{[])/.exec(content)
  if (pattern) {
    const read = readDeclarators(content.slice(pattern[0].length), {
      ...freshScan(),
      expectName: true,
    })
    return { names: read.names, side: { block: false, decl: read.scan }, unread: true }
  }
  const decl = DECL_RE.exec(content)
  if (decl) {
    const isList = /^export\s+(?:declare\s+)?(?:const|let|var)\s/.test(content)
    const read = isList
      ? readDeclarators(content.slice(decl[0].length), freshScan())
      : { names: [], scan: null, unread: false }
    return {
      names: [decl[1]!, ...read.names],
      side: { block: false, decl: read.scan },
      unread: read.unread,
    }
  }
  const none = { block: false, decl: null }
  const star = STAR_RE.exec(content)
  if (star?.[1] !== undefined) return { names: [star[1]], side: none }
  const base = star?.[2]!
    .split('/')
    .pop()!
    .replace(/\.[jt]sx?$/, '')
  return { names: base ? [base] : [], side: none }
}
