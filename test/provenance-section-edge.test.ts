import { describe, expect, it } from 'vitest'
import { validatePr } from '../src/pr/validate.js'
import {
  applyProvenanceSection,
  extractProvenanceSection,
  removeProvenanceSection,
} from '../src/pr/provenance-section.js'
import {
  VALID_BLOCK,
  VALID_BODY,
  VALID_RENDERED,
  VALID_SECTION,
  VALID_TITLE,
} from './helpers/pr.js'

const OPEN = '<!-- supervisor:provenance v1 -->'
const FENCED = ['```md', VALID_RENDERED, '```'].join('\n')
const OWN_BLOCK = '<details>\n<summary>Provenance</summary>\n\n- Agent: claude\n</details>'
const NEXT = VALID_RENDERED.replace('role: author', 'role: shepherd')

describe('provenance section edge cases', () => {
  it('ignores a fenced example of the format and uses the real Provenance block', () => {
    const fencedBlock = ['```md', '<details>', '<summary>Provenance</summary>', '</details>', '```']
    const body = `${FENCED}\n\n${fencedBlock.join('\n')}\n\n${OWN_BLOCK}`
    expect(extractProvenanceSection(body)).toBeUndefined()
    expect(removeProvenanceSection(body)).toBe(body)
    const written = applyProvenanceSection(body, NEXT)
    expect(written.startsWith(`${FENCED}\n\n${fencedBlock.join('\n')}\n\n<details>`)).toBe(true)
    expect(written).toContain(`- Agent: claude\n\n${NEXT}\n\n</details>`)
    const onlyFenced = applyProvenanceSection(FENCED, NEXT)
    expect(onlyFenced).toBe(
      `${FENCED}\n\n<details>\n<summary>Provenance</summary>\n\n${NEXT}\n\n</details>\n`,
    )
  })

  it('does not call a fenced marker a stray marker', () => {
    const base = { title: VALID_TITLE, provenanceSection: VALID_SECTION, extraFields: ['machine'] }
    const rules = (body: string) => validatePr({ ...base, body }).errors.map((e) => e.rule)
    expect(rules(`${VALID_BODY}\n\n${FENCED}`)).toEqual([])
    expect(rules(`${VALID_BODY}\n\n${OPEN}`)).toEqual(['provenance-in-body'])
  })

  it('leaves an opening marker unmatched when another opens before a close', () => {
    const body = `Intro\n${OPEN}\n- role: author\n\n${VALID_RENDERED}\nTail`
    expect(extractProvenanceSection(body)).toBe(VALID_SECTION)
    expect(removeProvenanceSection(body)).toBe(`Intro\n${OPEN}\n- role: author\n\nTail`)
  })

  it('replaces the first section where it stands and keeps notes after it', () => {
    const body = `${OWN_BLOCK.replace('</details>', '')}${VALID_RENDERED}\n- Notes: keep me\n</details>\n${VALID_RENDERED}\nEnd`
    const written = applyProvenanceSection(body, NEXT)
    expect(written).toBe(
      body.replace(VALID_RENDERED, NEXT).replace(`\n${VALID_RENDERED}\nEnd`, '\nEnd'),
    )
    expect(written.indexOf(NEXT)).toBeLessThan(written.indexOf('- Notes: keep me'))
    expect(written.match(/supervisor:provenance v1/g)).toHaveLength(1)
    expect(applyProvenanceSection(VALID_BLOCK.trimEnd(), NEXT)).toContain(NEXT)
    expect(applyProvenanceSection(`Top\n${VALID_RENDERED}`, NEXT)).toBe(`Top\n${NEXT}`)
  })

  it('removes only complete spans and keeps unmatched markers and the notes between them', () => {
    const CLOSE = '<!-- /supervisor:provenance -->'
    const body = [VALID_RENDERED, OPEN, 'notes A', VALID_RENDERED, 'notes B', CLOSE, 'tail'].join(
      '\n',
    )
    const kept = [OPEN, 'notes A', 'notes B', CLOSE, 'tail'].join('\n')
    expect(removeProvenanceSection(body)).toBe(kept)
    expect(applyProvenanceSection(body, NEXT)).toBe(
      [NEXT, OPEN, 'notes A', 'notes B', CLOSE, 'tail'].join('\n'),
    )
  })

  it('flags an unclosed fence and a stray closing marker, and passes closed fences', () => {
    const base = { title: VALID_TITLE, provenanceSection: VALID_SECTION, extraFields: ['machine'] }
    const rules = (body: string) => validatePr({ ...base, body }).errors.map((e) => e.rule)
    expect(rules(`${VALID_BODY}\n\n\`\`\`js\ncode`)).toEqual(['unclosed-code-fence'])
    expect(rules(`${VALID_BODY}\n\n\`\`\`js\ncode\n\`\`\``)).toEqual([])
    expect(rules(`${VALID_BODY}\n\n<!-- /supervisor:provenance -->`)).toEqual([
      'provenance-in-body',
    ])
  })
})
