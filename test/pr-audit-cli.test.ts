import { describe, expect, it } from 'vitest'
import { createFakeGh, okJson } from './helpers/pr.js'
import { runPrCli } from './helpers/pr-list.js'

const REPO = 'example-org/example-repo'
const DIFF = `diff --git a/src/legacy-widget.ts b/src/legacy-widget.ts
deleted file mode 100644
`

describe('supervisor pr audit', () => {
  const run = (diff: string) =>
    createFakeGh((args) => {
      if (args[0] === 'issue') return okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
      if (args.includes('Accept: application/vnd.github.diff'))
        return { code: 0, stdout: diff, stderr: '' }
      return okJson({ number: 5, url: 'u', nodeId: 'n', title: 't', body: 'body' })
    }).run

  it('prints findings, or none, and exits 0', async () => {
    const found = await runPrCli(['pr', 'audit', REPO, '5'], run(DIFF))
    expect(found).toMatchObject({ code: 0, stderr: '' })
    expect(found.stdout).toContain('[issue-supersession] #50 ("Add legacyWidget")')
    const none = await runPrCli(['pr', 'audit', REPO, '5'], run(''))
    expect(none).toEqual({ code: 0, stdout: 'No findings.\n', stderr: '' })
    const json = await runPrCli(['pr', 'audit', REPO, '5', '--json'], run(''))
    expect(JSON.parse(json.stdout)).toEqual({ errors: [], advisories: [], warnings: [] })
  })

  it('ignores the provenance section when it looks for issue dispositions', async () => {
    const section =
      '<!-- supervisor:provenance v1 -->\n- machine: Closes #50\n<!-- /supervisor:provenance -->'
    const body = `body\n${section}`
    const gh = createFakeGh((args) => {
      if (args[0] === 'issue') return okJson([{ number: 50, title: 'Add legacyWidget', url: 'u' }])
      if (args.includes('Accept: application/vnd.github.diff'))
        return { code: 0, stdout: DIFF, stderr: '' }
      return okJson({ number: 5, url: 'u', nodeId: 'n', title: 't', body })
    })
    const res = await runPrCli(['pr', 'audit', REPO, '5'], gh.run)
    expect(res.stdout).toContain('[issue-supersession] #50')
  })

  it('shows help, rejects bad arguments, and exits 1 when GitHub cannot be read', async () => {
    expect((await runPrCli(['pr', 'audit', '--help'], run(''))).stdout).toContain(
      'supervisor pr audit',
    )
    for (const args of [
      ['pr', 'audit'],
      ['pr', 'audit', 'nope', '5'],
      ['pr', 'audit', REPO, 'x'],
    ]) {
      const bad = await runPrCli(args, run(''))
      expect(bad.code).toBe(2)
      expect(bad.stderr).toContain('supervisor pr audit:')
    }
    const down = createFakeGh(() => ({ code: 1, stdout: '', stderr: 'HTTP 502' })).run
    const res = await runPrCli(['pr', 'audit', REPO, '5'], down)
    expect(res.code).toBe(1)
    expect(res.stderr).toContain('HTTP 502')
  })
})
