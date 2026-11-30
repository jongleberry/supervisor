import { describe, expect, it } from 'vitest'
import { adviseSupersession, auditPr } from '../src/pr/pr-audit.js'
import { createFakeGh, okJson } from './helpers/pr.js'
import { DELETE_DIFF, ok, REPO, world } from './helpers/pr-audit.js'

const full = Array.from({ length: 100 }, (_, i) => ({ number: i + 1, title: `t${i}`, url: 'u' }))

describe('supersession search truncation', () => {
  it('warns, and does not pass silently, when a term search returns a full page', async () => {
    const gh = world({ diff: ok(DELETE_DIFF), search: okJson(full) })
    const audit = await auditPr(gh.run, REPO, 7, '')
    expect(audit.warnings).toHaveLength(2)
    expect(audit.warnings[0]).toContain('was truncated')
    expect(audit.errors).toHaveLength(100)
    const call = gh.calls.find((c) => c.args[0] === 'issue')
    expect(call?.args[call.args.indexOf('--limit') + 1]).toBe('100')
  })

  it('carries the truncation warning into the create-time advisory', async () => {
    const gh = createFakeGh((args) => (args[0] === 'diff' ? ok(DELETE_DIFF) : okJson(full)))
    expect(await adviseSupersession(gh.run, REPO, 'main', 'topic', '/work')).toContainEqual(
      expect.stringContaining('warning: The open-issue search'),
    )
  })
})
