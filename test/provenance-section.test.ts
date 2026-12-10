import { describe, expect, it } from 'vitest'
import { PROVENANCE_END_MARKER, validateProvenanceSection } from '../src/pr/provenance.js'
import {
  applyProvenanceSection,
  bodyClaim,
  extractProvenanceSection,
  removeProvenanceSection,
  sectionField,
} from '../src/pr/provenance-section.js'
import { VALID_BLOCK, VALID_RENDERED, VALID_SECTION } from './helpers/pr.js'

const BODY = '## Problem\n\nSaw X.'
const OWN_BLOCK =
  '<details>\n<summary>Provenance</summary>\n\n- Verified in: ci\n- Agent: claude\n</details>'

describe('provenance section in a description', () => {
  it('appends a collapsed block when the body has none', () => {
    expect(applyProvenanceSection(BODY, VALID_RENDERED)).toBe(`${BODY}\n\n${VALID_BLOCK}`)
    expect(applyProvenanceSection('', VALID_RENDERED)).toBe(VALID_BLOCK)
  })

  it('joins the one block the agent wrote, with or without a trailing blank line', () => {
    const joined = applyProvenanceSection(`${BODY}\n\n${OWN_BLOCK}\n\nAfter.`, VALID_RENDERED)
    expect(joined).toBe(
      `${BODY}\n\n<details>\n<summary>Provenance</summary>\n\n- Verified in: ci\n- Agent: claude\n\n${VALID_RENDERED}\n\n</details>\n\nAfter.`,
    )
    const spaced = applyProvenanceSection(
      OWN_BLOCK.replace('</details>', '\n</details>'),
      VALID_RENDERED,
    )
    expect(spaced).toContain(`claude\n\n${VALID_RENDERED}\n\n</details>`)
    expect(spaced.match(/<details>/g)).toHaveLength(1)
  })

  it('adds a new block when the agent block never closes', () => {
    const open = '<details>\n<summary>Provenance</summary>\n- a: b'
    expect(applyProvenanceSection(open, VALID_RENDERED)).toBe(`${open}\n\n${VALID_BLOCK}`)
  })

  it('replaces an existing section in place', () => {
    const existing = `${BODY}\n\n${VALID_BLOCK}\nTail.`
    const next = VALID_RENDERED.replace('role: author', 'role: shepherd')
    expect(applyProvenanceSection(existing, next)).toBe(existing.replace(VALID_RENDERED, next))
  })

  it('extracts, removes and reads the section, tolerating CRLF', () => {
    const body = `${BODY}\n\n${VALID_BLOCK}`.replace(/\n/g, '\r\n')
    expect(extractProvenanceSection(body)).toBe(VALID_SECTION)
    expect(removeProvenanceSection(body)).not.toContain('supervisor:provenance')
    expect(bodyClaim(body)).toEqual({ session: 'session-123', ids: {}, role: 'author' })
    expect(sectionField(VALID_SECTION, 'machine')).toBe('workstation-1')
    expect(sectionField(VALID_SECTION, 'absent')).toBe('')
  })

  it('finds nothing without both markers, or without an author or shepherd claim', () => {
    expect(extractProvenanceSection(VALID_SECTION)).toBeUndefined()
    expect(removeProvenanceSection(VALID_SECTION)).toBe(VALID_SECTION)
    expect(bodyClaim(BODY)).toBeNull()
    expect(bodyClaim(VALID_RENDERED.replace('role: author', 'role: reviewer'))).toBeNull()
    expect(bodyClaim(VALID_RENDERED.replace('session-123', ''))).toBeNull()
  })

  it('validates a section with its closing marker and rejects the dropped reviewer role', () => {
    expect(validateProvenanceSection(VALID_RENDERED, ['machine']).errors).toEqual([])
    expect(VALID_RENDERED.endsWith(PROVENANCE_END_MARKER)).toBe(true)
    const reviewer = validateProvenanceSection(VALID_SECTION.replace('author', 'reviewer'), [
      'machine',
    ])
    expect(reviewer.errors).toEqual([
      {
        rule: 'provenance-role',
        message:
          'Provenance `role` must be one of: author, shepherd. The reviewer role is no longer supported.',
      },
    ])
  })
})
