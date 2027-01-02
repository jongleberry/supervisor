import { scanDiff, type CheckName, type Hit } from '../../src/diffcheck/index.js'

interface FileDiff {
  path: string
  /** `+text`, `-text` or ` text` lines of one hunk that starts at line `start`. */
  lines?: string[]
  start?: number
  status?: 'added' | 'deleted' | 'renamed'
  from?: string
  /** An image or another file whose content Git does not show. */
  binary?: boolean
}

/** A git unified diff of the given files. */
export function diffOf(...files: FileDiff[]): string {
  return files
    .map(({ path, lines = [], start = 1, status, from, binary }) => {
      const old = from ?? path
      const head = [`diff --git a/${old} b/${path}`]
      if (status === 'added') head.push('new file mode 100644')
      if (status === 'deleted') head.push('deleted file mode 100644')
      if (status === 'renamed')
        head.push('similarity index 90%', `rename from ${old}`, `rename to ${path}`)
      if (binary) head.push(`Binary files a/${old} and b/${path} differ`)
      if (lines.length === 0) return head.join('\n')
      const counted = lines.filter((l) => l[0] !== '\\')
      const [a, b] = [
        counted.filter((l) => l[0] !== '+').length,
        counted.filter((l) => l[0] !== '-').length,
      ]
      head.push(
        `--- a/${old}`,
        `+++ b/${path}`,
        `@@ -${start},${a} +${start},${b} @@ ctx`,
        ...lines,
      )
      return head.join('\n')
    })
    .join('\n')
    .concat('\n')
}

/** A diff that raises one question, `test-removals`, and nothing else. */
export const DELETED_TEST = diffOf({
  path: 'test/a.test.ts',
  status: 'deleted',
  lines: ["-it('adds', () => expect(add(1, 2)).toBe(3))"],
})

/** The hits of one check over one changed file, as `rule file:line` strings. */
export function hitsFor(check: CheckName, file: FileDiff): string[] {
  return scanDiff(diffOf(file), [check]).map(
    (hit: Hit) => `${hit.rule} ${hit.file}${hit.line === undefined ? '' : `:${hit.line}`}`,
  )
}
