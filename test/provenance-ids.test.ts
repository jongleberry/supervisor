import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sanitizeProvenanceInput } from '../src/pr/provenance-sanitize.js'
import { resolveProvenanceFields } from '../src/config/provenance.js'
import { renderProvenanceLines, validateProvenanceSection } from '../src/pr/provenance.js'
import { sectionClaim } from '../src/pr/provenance-section.js'
import {
  callMcpTool,
  VALID_BODY,
  VALID_PROVENANCE,
  VALID_TITLE,
  writePrConfig,
} from './helpers/pr.js'

const IDS = { 'claude-local': 'abc-123', 'claude-cloud': 'session_01Example' }
const REPO = 'example-org/example-repo'

let temp: string
let configPath: string

beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), 'supervisor-provenance-ids-'))
  configPath = await writePrConfig(temp, 'config.json')
})

afterAll(async () => {
  await rm(temp, { recursive: true, force: true })
})

const validate = (provenance: unknown, env: Record<string, string> = {}) =>
  callMcpTool(
    'pr_validate',
    { repository: REPO, title: VALID_TITLE, body: VALID_BODY, provenance },
    { env: { SUPERVISOR_CONFIG: configPath, ...env } },
  )

describe('provenance ids line', () => {
  it('renders sorted ids after the session, and nothing for none', () => {
    const lines = renderProvenanceLines({ ...VALID_PROVENANCE, ids: IDS }, ['machine']).split('\n')
    expect(lines.slice(4, 7)).toEqual([
      '- session: session-123',
      '- ids: claude-cloud=session_01Example, claude-local=abc-123',
      '- role: author',
    ])
    expect(renderProvenanceLines({ ...VALID_PROVENANCE, ids: {} }, [])).not.toContain('- ids:')
    expect(renderProvenanceLines(VALID_PROVENANCE, [])).not.toContain('- ids:')
  })

  it('validates and parses the line, and reads a section without one', () => {
    const section = renderProvenanceLines({ ...VALID_PROVENANCE, ids: IDS }, ['machine'])
    expect(validateProvenanceSection(section, ['machine']).parsed?.ids).toEqual(IDS)
    const plain = renderProvenanceLines(VALID_PROVENANCE, ['machine'])
    expect(validateProvenanceSection(plain, ['machine']).parsed?.ids).toEqual({})
    for (const bad of ['no spaces', 'a=b, a=c', 'Bad=x', '=x', '']) {
      const errors = validateProvenanceSection(plain.replace('- role', `- ids: ${bad}\n- role`), [
        'machine',
      ]).errors
      expect(
        errors.map((e) => e.rule),
        bad,
      ).toContain('provenance-ids')
    }
  })

  it('reads ids from a claim leniently', () => {
    const section = '- session: s\n- ids: claude-local=a, junk\n- role: shepherd'
    expect(sectionClaim(section)).toEqual({
      session: 's',
      ids: { 'claude-local': 'a' },
      role: 'shepherd',
    })
    expect(sectionClaim('- session: s\n- role: reviewer')).toBeNull()
  })

  it('strips credentials from ids', () => {
    const clean = sanitizeProvenanceInput({
      ...VALID_PROVENANCE,
      ids: { 'claude-local': 'ghp_1234567890abcdefghijklmnop123456' },
    })
    expect(clean.redacted).toBe(true)
    expect(sanitizeProvenanceInput(VALID_PROVENANCE).input).not.toHaveProperty('ids')
  })
})

describe('MCP provenance ids', () => {
  it('accepts ids and renders them', async () => {
    const res = await validate({ ...VALID_PROVENANCE, ids: IDS })
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toMatchObject({ valid: true })
    expect(String((res.structuredContent as { provenance: string }).provenance)).toContain(
      '- ids: claude-cloud=session_01Example, claude-local=abc-123',
    )
  })

  it('leaves the scope fields to validation when none are passed', async () => {
    const { fields: _fields, ...bare } = VALID_PROVENANCE
    const res = await validate(bare)
    expect(res.structuredContent).toMatchObject({ valid: false })
  })

  it('rejects ids that are not an object of single-line recordable values', async () => {
    for (const ids of [
      'x',
      { 'claude-local': 5 },
      { 'claude-local': 'a\nb' },
      { Bad: 'x' },
      { k: 'a b' },
    ]) {
      const res = await validate({ ...VALID_PROVENANCE, ids })
      expect(res.isError, JSON.stringify(ids)).toBe(true)
    }
  })

  it('fills the herdr pane, workspace and machine from the server environment', async () => {
    const env = { HERDR_PANE_ID: 'w2R:p2', HERDR_WORKSPACE_ID: 'w2R', SUPERVISOR_MACHINE: 'Studio' }
    const section = async (provenance: unknown, extra = env) =>
      String(
        ((await validate(provenance, extra)).structuredContent as { provenance: string })
          .provenance,
      )
    expect(await section(VALID_PROVENANCE)).toContain(
      '- ids: herdr-pane=w2R:p2, herdr-workspace=w2R, machine=studio',
    )
    // What the agent passed wins, and a pane it passed keeps the server from adding another place.
    const given = { ...VALID_PROVENANCE, ids: { 'herdr-pane': 'w9:p9', machine: 'laptop' } }
    expect(await section(given)).toContain('- ids: herdr-pane=w9:p9, machine=laptop\n')
    const partial = { ...VALID_PROVENANCE, ids: { 'claude-local': 'abc' } }
    expect(await section(partial)).toContain('claude-local=abc, herdr-pane=w2R:p2')
    // Without SUPERVISOR_MACHINE no machine is recorded, and the hostname never is.
    const noMachine = { HERDR_PANE_ID: 'w2R:p2' } as unknown as typeof env
    expect(await section(VALID_PROVENANCE, noMachine)).toContain('- ids: herdr-pane=w2R:p2\n')
    // Without a pane in the environment nothing is added.
    expect(await section(VALID_PROVENANCE, {} as typeof env)).not.toContain('- ids:')
  })
})

describe('configured provenance fields', () => {
  it('reserves ids for the session ids line', async () => {
    const path = await writePrConfig(temp, 'ids-config.json', {
      provenance: { fields: ['ids', 'machine'] },
      scopes: [],
    })
    const { extraFields } = await resolveProvenanceFields({ SUPERVISOR_CONFIG: path }, temp, REPO)
    expect(extraFields).toEqual(['machine'])
  })
})
