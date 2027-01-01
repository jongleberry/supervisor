import { describe, expect, it } from 'vitest'
import { evidenceOf } from '../src/diffcheck/evidence.js'
import { diffOf } from './helpers/diff.js'

// Split, so that no scanner takes this file for one that holds a key.
const marked = (line: string) =>
  line.replace(/BEGIN|END/, (word) => '-----' + word + ' PRIVATE KEY-----')
const KEY = 'exampleKeyBody'.repeat(5)
const diffWith = (...rows: string[]) =>
  diffOf({ path: 'src/config.ts', lines: rows.map(marked) }, { path: 'src/b.ts', lines: ['+b()'] })
const patchOf = (diff: string) => (evidenceOf(diff) as { patch: string }).patch

describe('the diff a classifier is shown', () => {
  it('is the whole diff, up to 100,000 characters', () => {
    const base = diffOf({ path: 'src/a.ts', lines: ['+end'] })
    const diff = base.replace('end', 'z'.repeat(100_003 - base.length))
    expect(diff).toHaveLength(100_000)
    expect(evidenceOf(diff)).toEqual({ patch: diff })
    expect(evidenceOf(`${diff}\n`)).toEqual({ unshown: 'its diff is 100001 characters long' })
  })

  it('masks a secret and keeps the rest of its line', () => {
    const line = '-const password = "example-placeholder" // old'
    const patch = patchOf(diffOf({ path: 'src/a.ts', lines: [line] }))
    expect(patch).not.toContain('example-placeholder')
    expect(patch).toContain('-const [redacted] // old')
  })

  it.each([
    ['a whole key', ['-BEGIN', `-${KEY}`, '-exampleKeyTail==', '-END']],
    ['a key with no end', [' BEGIN', `-${KEY}`, ' exampleKeyTail']],
    ['a key with no start', [`-${KEY}`, ' exampleKeyTail', '-END']],
    ['a row of a key', [`-${KEY}`]],
  ])('masks %s and keeps the rows', (_name, rows) => {
    const patch = patchOf(diffWith(...rows))
    expect(patch).not.toMatch(/exampleKey|PRIVATE KEY/)
    expect(patch).toContain(rows.map((line) => line[0] + '[redacted]').join('\n'))
    expect(patch).toContain('+b()')
  })

  it('keeps hunk positions when a key spans hunks', () => {
    const tail = marked('@@ -20,2 +19,1 @@ ctx\n exampleKeyTail\n-END\n')
    const patch = patchOf(
      diffOf({ path: 'src/a.ts', lines: [marked('-key = "BEGIN'), ' exampleKeyBody'] }) + tail,
    )
    expect(patch).toContain(' [redacted]\n@@ -20,2 +19,1 @@ ctx\n [redacted]\n-[redacted]')
    expect(patch).not.toContain('exampleKey')
  })

  it.each([
    ['after the start of a key', [' BEGIN', '+  retry: 4,']],
    ['before the end of a key', ['+  retry: 4,', ' END']],
    ['of one word after the start of a key', [' BEGIN', '+  999999', ` ${KEY}`]],
    ['of one word before the end of a key', ['+  true', ' END']],
    ['of one word after a row of a key', [` ${KEY}`, '+  true', ` ${KEY}`, ' END']],
  ])('is not shown when masking would hide a changed line %s', (_name, rows) => {
    expect(evidenceOf(diffWith(...rows))).toEqual({
      unshown: 'a changed line is next to a private key',
    })
  })
})
