import { describe, expect, it } from 'vitest'
import { stripCredentials } from '../src/lib/redact.js'
import { parseDispositions } from '../src/pr/issue-audit.js'
import { sectionField } from '../src/pr/provenance-section.js'
import { validatePr } from '../src/pr/validate.js'

const REPO = 'example-org/example-repo'
const refs = (text: string) => [...parseDispositions(`## Related issues\n${text}`, REPO).refs]

describe('a description written to be slow to read', () => {
  // A pattern that reads the rest of the text from every position takes minutes on these, so the
  // test's own timeout fails it. One that reads each character once takes milliseconds.
  const long = (text: string) => text.repeat(1_000_000 / text.length)

  it.each(['a', 'a.', 'a-', 'eyJabcdefghij-', 'token_', 'https://', ' '])(
    'strips credentials from a long run of %j',
    (text) => {
      expect(stripCredentials(long(text))).toEqual({ text: long(text), redacted: false })
    },
  )

  it.each(['a', 'a/', 'http://', '<!--'])('reads issue references before a long %j', (text) => {
    expect(refs(`Refs #7 why ${long(text)}`)).toEqual([`${REPO}#7`])
  })

  it('reads keep-open markers that never close', () => {
    const marker = '<!-- issue-audit: keep-open #1 because unrelated: x'
    const keepOpen = (text: string) => [...parseDispositions(text, REPO).keepOpen]
    expect(keepOpen(long(`${marker} `))).toEqual([])
    expect(keepOpen(`${marker} -->\n${marker.replace('#1', '#2')}`)).toEqual([`${REPO}#1`])
  })

  it('strips the header of each private key that never ends', () => {
    const header = '-----BEGIN PRIVATE KEY-----'
    const { text } = stripCredentials(long(`${header}\n`))
    expect(text.replaceAll('[REDACTED]\n', '')).toBe('')
  })

  it('reads a heading and a provenance field with a long run of spaces', () => {
    const body = `## Problem${long(' ')}x`
    expect(validatePr({ title: 't', body, provenanceSection: '', extraFields: [] }).valid).toBe(
      false,
    )
    expect(sectionField(`- role:${long(' ')}author`, 'role')).toBe('author')
  })
})

describe('what does not explain an issue reference', () => {
  it.each([
    'Refs #7, https://github.com/o/r/issues/5',
    'Refs #7 https://github.com/o/r/issues/5#12',
    'Refs #7 (-https://github.com/o/r/pull/5)',
    'Refs #7, o/r#9',
  ])('%s', (text) => {
    expect(refs(text)).toEqual([])
  })

  it('a URL of anything else does', () => {
    expect(refs('Refs #7 https://example.com/design')).toEqual([`${REPO}#7`])
  })
})

describe('credentials in a URL', () => {
  it('needs a scheme with a letter', () => {
    expect(stripCredentials('1://user:pass1234@host').redacted).toBe(false)
    expect(stripCredentials('git+ssh://user:pass1234@host').text).toBe('git+ssh://[REDACTED]@host')
  })

  it('keeps a token with one part, which is no JWT', () => {
    expect(stripCredentials('eyJhbGciOiJIUzI1NiJ9 eyJhbGciOiJIUzI1NiJ9').redacted).toBe(false)
  })
})
