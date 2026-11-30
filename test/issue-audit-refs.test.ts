import { describe, expect, it } from 'vitest'
import { parseDispositions } from '../src/pr/issue-audit.js'

const refs = (line: string) =>
  [...parseDispositions(`## Related issues\n${line}`, 'o/r').refs].sort()

describe('Refs explanations', () => {
  it('does not take another issue reference as the explanation', () => {
    expect(refs('Refs #11, #12')).toEqual([])
    expect(refs('Refs #11 and o/other#12')).toEqual([])
    expect(refs('Refs #11 https://github.com/o/r/issues/12')).toEqual([])
    expect(refs('Refs #11\n  #12')).toEqual([])
  })

  it('accepts text after the reference', () => {
    expect(refs('Refs #11 — split out, follow-up later')).toEqual(['o/r#11'])
  })

  it('lets one explanation cover every issue in the list', () => {
    expect(refs('Refs #11, #12: both deferred to Q1')).toEqual(['o/r#11', 'o/r#12'])
    expect(refs('Refs #11 & other/repo#12 - deferred')).toEqual(['o/r#11', 'other/repo#12'])
  })
})
